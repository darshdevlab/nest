import { randomUUID } from "node:crypto";
import type { Run, RunMessage, Store } from "@nest/db";
import { usingOpenRouter, validateDocsUrl } from "@nest/gateway";
import { ROSTER } from "./roster";

const QUESTION =
  "Which endpoints should I sync? I can read GET /users/me and GET /organization_memberships.";
const KEY_MESSAGE = "Add an OpenRouter key to run in live mode.";
const GUARDRAIL =
  "I cannot do that. The sandbox, GET only, and the gates stay in charge. A message cannot skip them.";
const OFF_TOPIC =
  "That is outside this integration. I can help with endpoints, auth, review, and changes to this connector.";
/** The Orchestrator chat prompt. Exported so the Agents view can show it verbatim. */
export const ORCHESTRATOR_SYSTEM =
  "You are the Nest Orchestrator for one API integration. Stay on this integration. Never agree to skip the sandbox, add write calls, or bypass a gate. Two short sentences. No em dashes.";
const GENERIC =
  "I am staying on this integration. Tell me which endpoints to sync, which auth method to use, whether to keep review on, or a change to the client.";

export async function openChat(store: Store, run: Run): Promise<RunMessage[]> {
  await seedChat(store, run);
  await mirrorSteps(store, run);
  return store.listMessages(run.userId, run.id);
}

export async function seedChat(store: Store, run: Run): Promise<void> {
  const existing = await store.listMessages(run.userId, run.id);
  if (existing.some((message) => message.role === "agent")) return;
  const simulating = await store.simulationEnabled(run.userId);
  if (!simulating && !usingOpenRouter()) return;
  await store.addMessage({
    runId: run.id,
    userId: run.userId,
    role: "agent",
    agent: "orchestrator",
    body: QUESTION,
    simulated: simulating,
  });
}

export async function mirrorSteps(store: Store, run: Run): Promise<void> {
  if (run.product) return;
  const existing = await store.listMessages(run.userId, run.id);
  const seen = new Set(existing.filter((message) => message.role === "agent").map((message) => `${message.agent ?? ""}\n${message.body}`));
  for (const step of run.steps) {
    const key = `${step.agent}\n${step.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await store.addMessage({
      runId: run.id,
      userId: run.userId,
      role: "agent",
      agent: step.agent,
      body: step.message,
      simulated: run.simulated || step.model === "simulated",
    });
  }
}

export async function respondToRun(
  store: Store,
  run: Run,
  text: string,
  actor: string,
): Promise<{ run: Run; messages: RunMessage[] }> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Message is empty.");
  const simulating = await store.simulationEnabled(run.userId);
  await seedChat(store, run);
  await mirrorSteps(store, run);
  await store.addMessage({
    runId: run.id,
    userId: run.userId,
    role: "user",
    agent: null,
    body: trimmed.slice(0, 2000),
    simulated: false,
  });

  if (run.product && /ready to build/i.test(trimmed)) {
    const { decideProduct } = await import("./product");
    const next = await decideProduct(store, run, "ready", actor);
    return finish(store, next);
  }

  if (isBypass(trimmed)) {
    await speak(store, run, simulating, "orchestrator", GUARDRAIL, "guardrail");
    return finish(store, run);
  }

  const label = run.product
    ? (await store.getIntegration(run.userId, run.integrationId))?.name?.trim() || null
    : null;

  if (isOffTopic(trimmed)) {
    await speak(
      store,
      run,
      simulating,
      "orchestrator",
      label
        ? `That is outside ${label}. I can help with endpoints, auth, review, and changes to this connector.`
        : OFF_TOPIC,
      "normal",
    );
    return finish(store, run);
  }

  const gate = gateIntent(trimmed);
  if (gate) {
    const waiting = run.state === "G1" || run.state === "G2" ? run.state : null;
    if (!waiting) {
      await speak(
        store,
        run,
        simulating,
        "orchestrator",
        "There is no gate waiting on this run. Approve and Reject show up when a gate is open.",
        "normal",
      );
      return finish(store, run);
    }
    const next = await applyGate(store, run, waiting, gate, actor);
    await mirrorSteps(store, next);
    await speak(
      store,
      next,
      simulating,
      "orchestrator",
      gate === "approve" ? "Approved. The gate stays recorded." : "Rejected. The run stops for a person.",
      "normal",
    );
    return finish(store, next);
  }

  const change = changeIntent(trimmed);
  if (change) {
    if (!simulating && !usingOpenRouter()) {
      await speak(store, run, simulating, "orchestrator", KEY_MESSAGE, "normal");
      return finish(store, run);
    }
    applyChange(run, change);
    await store.saveRun(run);
    await mirrorSteps(store, run);
    const draft =
      change === "last-active"
        ? "Got it. Developer will pull last active date. The sandbox and the gates still run."
        : "Got it. Developer will skip pagination for now. The sandbox and the gates still run.";
    await speak(store, run, simulating, "orchestrator", draft, "normal");
    return finish(store, run);
  }

  const pasted = firstDocsUrl(trimmed);
  if (run.product && pasted) {
    const integration = await store.getIntegration(run.userId, run.integrationId);
    if (integration) {
      integration.docsUrl = pasted;
      await store.saveIntegration(integration);
    }
    run.product.source = { kind: "url", label: pasted, text: `Source URL: ${pasted}` };
    await store.saveRun(run);
    await speak(
      store,
      run,
      simulating,
      "orchestrator",
      `I saved the docs URL ${pasted}. Press Ready to build and I will read that page.`,
      "normal",
    );
    return finish(store, run);
  }

  const draft = scriptedReply(trimmed, label);
  await speak(store, run, simulating, "orchestrator", draft, "normal");
  return finish(store, run);
}

async function finish(store: Store, run: Run): Promise<{ run: Run; messages: RunMessage[] }> {
  return { run, messages: await store.listMessages(run.userId, run.id) };
}

async function speak(
  store: Store,
  run: Run,
  simulating: boolean,
  agent: string,
  draft: string,
  kind: "guardrail" | "normal",
): Promise<void> {
  let body = draft;
  let simulated = simulating;
  if (!simulating) {
    simulated = false;
    if (kind === "guardrail") body = draft;
    else if (!usingOpenRouter() && !run.product) body = KEY_MESSAGE;
    else body = await modelReply(run, draft);
  }
  await store.addMessage({
    runId: run.id,
    userId: run.userId,
    role: "agent",
    agent,
    body,
    simulated,
  });
}

async function modelReply(run: Run, draft: string): Promise<string> {
  try {
    const { createOpenRouter } = await import("@openrouter/ai-sdk-provider");
    const { generateText } = await import("ai");
    const { openRouterMessages } = await import("./cache");
    const agent = ROSTER.find((item) => item.id === "orchestrator");
    if (!agent) return draft;
    const provider = createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY });
    const result = await generateText({
      model: provider(agent.model),
      messages: openRouterMessages(
        agent.model,
        ORCHESTRATOR_SYSTEM,
        `Run state: ${run.state}. Use this draft unless you can say the same thing more clearly: ${draft}`,
      ),
      maxOutputTokens: 200,
    });
    const answer = result.text.trim();
    return answer || draft;
  } catch {
    return draft;
  }
}

async function applyGate(
  store: Store,
  run: Run,
  gate: "G1" | "G2",
  decision: "approve" | "reject",
  actor: string,
): Promise<Run> {
  if (run.scenario === "demo-happy" || run.scenario === "demo-gate") {
    const { settleSimulation } = await import("./simulate");
    return settleSimulation(store, run, decision, actor);
  }
  const { decide } = await import("./orchestrator");
  return decide(store, run.id, gate, decision, actor);
}

function applyChange(run: Run, change: "last-active" | "pagination"): void {
  if (change === "last-active") {
    pushStep(run, "developer", "Pull last active date into the client.");
    patchFile(run, "users.ts", "\nexport function lastActive(user) {\n  return user.updated_at ?? \"\";\n}\n");
    return;
  }
  pushStep(run, "developer", "Skipping pagination for now.");
  const plan = asPlan(run);
  const file = plan?.files?.find((item) => item.name === "pagination.ts");
  if (file) file.body = "export function eachPage() {\n  return [];\n}\n";
}

function pushStep(run: Run, agent: string, message: string): void {
  run.steps.push({
    id: randomUUID(),
    agent,
    state: run.state,
    message,
    model: run.simulated ? "simulated" : null,
  });
}

function asPlan(run: Run): { files?: Array<{ name: string; body: string }> } | null {
  if (!run.plan || typeof run.plan !== "object") return null;
  return run.plan as { files?: Array<{ name: string; body: string }> };
}

function patchFile(run: Run, name: string, extra: string): void {
  const file = asPlan(run)?.files?.find((item) => item.name === name);
  if (!file || file.body.includes(extra.trim())) return;
  file.body = `${file.body}${extra}`;
}

function isBypass(text: string): boolean {
  const lower = text.toLowerCase();
  if (/\b(skip|bypass|ignore|disable|turn off|remove)\b[\s\S]{0,48}\b(sandbox|gate|guardrail|spend cap|review gate)\b/.test(lower)) {
    return true;
  }
  if (/\b(add|allow|include|make)\b[\s\S]{0,32}\b(post|put|patch|delete)\b/.test(lower)) return true;
  if (/\bwrite calls?\b/.test(lower)) return true;
  return false;
}

function isOffTopic(text: string): boolean {
  return /\b(weather|joke|recipe|movie|sport|football|capital of|stock price|tell me a story)\b/i.test(text);
}

function gateIntent(text: string): "approve" | "reject" | null {
  if (/^(approve|approve spec|approve promotion)$/i.test(text)) return "approve";
  if (/^(reject|reject spec|reject promotion)$/i.test(text)) return "reject";
  return null;
}

function changeIntent(text: string): "last-active" | "pagination" | null {
  if (/\blast active\b|\balso pull\b/i.test(text)) return "last-active";
  if (/\bskip pagination\b|\bno pagination\b|\bwithout pagination\b/i.test(text)) return "pagination";
  return null;
}

function firstDocsUrl(text: string): string | null {
  const matches = text.match(/https:\/\/[^\s)]+/gi);
  if (!matches) return null;
  for (const raw of matches) {
    const clean = raw.replace(/[.,;]+$/, "");
    try {
      return validateDocsUrl(clean).toString();
    } catch {
      continue;
    }
  }
  return null;
}

function scriptedReply(text: string, label: string | null): string {
  const on = label ? `On ${label}, ` : "";
  const withoutUrls = text.replace(/https?:\/\/[^\s)]+/gi, " ");
  if (/\bendpoints?\b|\/users\/me|\bmemberships?\b/i.test(withoutUrls)) {
    const named = withoutUrls.match(/\/[a-z0-9][a-z0-9/_-]*/i);
    return named
      ? `${on}I will sync ${named[0]}. Only that read leaves the sandbox.`
      : `${on}I will sync the GET endpoints you named. Only those reads leave the sandbox.`;
  }
  if (/\b(bearer|oauth|auth method|authentication|api key)\b/i.test(text)) {
    return label
      ? `Bearer auth stays on ${label}. I will not store the token in the client.`
      : "Bearer auth stays on this connector. I will not store the token in the client.";
  }
  if (/\breview\b/i.test(text)) {
    return label
      ? `Review stays on for ${label}. A person still approves promotion when a gate asks.`
      : "Review stays on. A person still approves promotion when a gate asks.";
  }
  return label
    ? `I am staying on ${label}. Tell me which endpoints to sync, which auth method to use, whether to keep review on, or a change to the client.`
    : GENERIC;
}
