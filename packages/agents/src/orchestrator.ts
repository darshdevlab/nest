import { randomUUID } from "node:crypto";
import type { IntegrationStatus, Run, Scenario, Store } from "@nest/db";
import {
  DEV_TEST_LOOP_CAP,
  QA_LOOP_CAP,
  GatewayError,
  assertPublicHost,
  assertReadOnlyPlan,
  charge,
  chargeTokens,
  codePlanSchema,
  decryptToken,
  designSchema,
  fetchDocs,
  inspectDocs,
  parseAgentJson,
  redact,
  reviewSchema,
  specSchema,
  authorizeTool,
  usingOpenRouter,
  validateDocsUrl,
  type CodePlan,
  type DocsFetch,
  type Spec,
} from "@nest/gateway";
import { CALENDLY_CLIENT_SOURCE, CALENDLY_HOST, CALENDLY_READS } from "@nest/calendly";
import { mapApiPayload, runSandbox, type FetchLike } from "@nest/sandbox";
import { runVercelSandbox } from "@nest/sandbox/vercel";
import { complete } from "./llm";

export interface AdvanceOptions {
  docsBody?: string;
  fetchImpl?: FetchLike;
  docsFetch?: DocsFetch;
  invoke?: (model: string) => Promise<unknown>;
  sandboxCreate?: Parameters<typeof runVercelSandbox>[0]["create"];
}

function emptyRun(userId: string, integrationId: string, scenario: Scenario, mode: "auto" | "manual"): Run {
  return {
    id: randomUUID(),
    userId,
    integrationId,
    state: "INTAKE",
    scenario,
    mode,
    spec: null,
    design: null,
    plan: null,
    sandbox: null,
    records: [],
    costUsd: 0,
    tokensIn: 0,
    tokensOut: 0,
    testLoops: 0,
    qaLoops: 0,
    toolCalls: 0,
    g1: null,
    g2: null,
    error: null,
    simulated: !usingOpenRouter(),
    steps: [],
    product: null,
    createdAt: new Date().toISOString(),
  };
}

async function audit(
  store: Store,
  run: Run,
  agent: string,
  decision: string,
  extra: { model?: string | null; tool?: string | null; args?: unknown } = {},
) {
  await store.appendAudit({
    userId: run.userId,
    runId: run.id,
    agent,
    model: extra.model ?? null,
    tool: extra.tool ?? null,
    args: redact(extra.args ?? {}),
    decision,
    costUsd: run.costUsd,
  });
}

function step(run: Run, agent: string, message: string, model: string | null = null) {
  run.steps.push({ id: randomUUID(), agent, state: run.state, message, model });
}

async function bill(store: Store, run: Run, costUsd: number, tokensIn: number, tokensOut: number) {
  const charged = charge(run.costUsd, costUsd);
  const tokens = chargeTokens(
    { input: run.tokensIn, output: run.tokensOut },
    { input: tokensIn, output: tokensOut },
  );
  run.costUsd = charged.spentUsd;
  run.tokensIn = tokens.input;
  run.tokensOut = tokens.output;
  if (charged.warn) {
    await store.addAlert({
      id: randomUUID(),
      userId: run.userId,
      integrationId: run.integrationId,
      level: "warning",
      kind: "spend",
      read: false,
      createdAt: new Date().toISOString(),
      message: `Run ${run.id} is past 80% of the $5 cap ($${run.costUsd.toFixed(2)}).`,
    });
  }
}

const RISK_USD = 2.5;

function humanSpec(run: Run): string | null {
  if (run.mode === "manual") return "This account reviews every run.";
  const endpoints = (run.spec as { endpoints?: Array<{ method?: string }> } | null)?.endpoints ?? [];
  const write = endpoints.find((endpoint) => endpoint.method && endpoint.method !== "GET" && endpoint.method !== "HEAD");
  if (write) return `Spec includes ${write.method}, so a person has to approve it.`;
  if (run.steps.some((step) => step.message.includes("Injection"))) return "Injection-like text was flagged.";
  if (run.costUsd >= RISK_USD) return "Spend crossed the $2.50 review line.";
  return null;
}

function humanPromote(run: Run): string | null {
  if (run.mode === "manual") return "This account reviews every run.";
  if (run.costUsd >= RISK_USD) return "Spend crossed the $2.50 review line.";
  return null;
}

async function mark(store: Store, run: Run, status: IntegrationStatus) {
  const integration = await store.getIntegration(run.userId, run.integrationId);
  if (!integration) return;
  integration.status = status;
  if (status === "Live") integration.lastSync = new Date().toISOString();
  await store.saveIntegration(integration);
}

export async function startRun(
  store: Store,
  input: {
    userId: string;
    app: string;
    name?: string;
    docsUrl: string;
    owner: string;
    scenario?: Scenario;
    mode?: "auto" | "manual";
  },
): Promise<Run> {
  const docs = validateDocsUrl(input.docsUrl);
  const integrationId = randomUUID();
  await store.saveIntegration({
    id: integrationId,
    userId: input.userId,
    app: input.app,
    name: input.name?.trim() || input.app,
    docsUrl: docs.toString(),
    status: "Building",
    owner: input.owner,
    lastSync: null,
    host: docs.hostname,
    activeVersionId: null,
  });
  const run = emptyRun(input.userId, integrationId, input.scenario ?? "happy", input.mode ?? "auto");
  await store.saveRun(run);
  return run;
}

const paused = new Set<Run["state"]>(["G1", "G2", "HALTED", "MONITOR", "NEEDS_HUMAN", "NEEDS_TOKEN", "NEEDS_KEY"]);
const LIVE_KEY_MESSAGE = "Add an OpenRouter key to run in live mode.";

export async function advance(store: Store, runId: string, options: AdvanceOptions = {}): Promise<Run> {
  const run = await store.loadRun(runId);
  if (!run) throw new GatewayError("Run not found.", "not-found");
  if (await store.halt(run.userId)) {
    run.state = "HALTED";
    run.error = "Kill switch is on.";
    step(run, "orchestrator", run.error);
    await audit(store, run, "orchestrator", "halted");
    await store.saveRun(run);
    await mark(store, run, "Halted");
    return run;
  }
  if (paused.has(run.state)) return run;

  const simulating = await store.simulationEnabled(run.userId);
  if (!simulating && !usingOpenRouter() && !options.invoke) {
    run.simulated = false;
    run.state = "NEEDS_KEY";
    run.error = LIVE_KEY_MESSAGE;
    step(run, "orchestrator", run.error);
    await audit(store, run, "orchestrator", "needs-key");
    await store.saveRun(run);
    return run;
  }
  run.simulated = simulating || !usingOpenRouter();

  try {
    switch (run.state) {
      case "INTAKE": {
        const url = await docsUrl(store, run);
        const raw = options.docsBody ?? (await fetchDocs(url, options.docsFetch));
        const docs = inspectDocs(url, raw);
        const completion = await complete({
          agentId: "doc-reader",
          halt: await store.halt(run.userId),
          mock: mockOf(run, docs.text, docs.injectionFlagged),
          invoke: options.invoke,
        });
        try {
          await applySpec(store, run, completion.model, completion.output, completion.usage, docs.injectionFlagged);
        } catch (error) {
          if (docs.injectionFlagged) {
            const message = error instanceof Error ? error.message : "Spec rejected.";
            throw new GatewayError(`Injection-like text was flagged and not followed. ${message}`, "schema");
          }
          throw error;
        }
        break;
      }
      case "DESIGN": {
        const completion = await complete({
          agentId: "architect",
          halt: await store.halt(run.userId),
          mock: mockOf(run, "", false),
          invoke: options.invoke,
        });
        const design = parseAgentJson(designSchema, completion.output);
        run.design = design;
        await bill(store, run, completion.usage.costUsd, completion.usage.inputTokens, completion.usage.outputTokens);
        const reviewReason = humanSpec(run);
        run.state = reviewReason ? "G1" : "BUILD";
        step(run, "architect", reviewReason ?? "TRD, HLD and LLD are ready.", completion.model);
        await useTool(store, run, "architect", "write_design");
        await audit(store, run, "architect", run.state, { model: completion.model, args: { reviewReason } });
        if (run.state === "G1") await mark(store, run, "Waiting approval");
        break;
      }
      case "BUILD": {
        const completion = await complete({
          agentId: "developer",
          halt: await store.halt(run.userId),
          mock: mockOf(run, await docsText(store, run, options), false),
          invoke: options.invoke,
        });
        const plan = parseAgentJson(codePlanSchema, completion.output);
        await bill(store, run, completion.usage.costUsd, completion.usage.inputTokens, completion.usage.outputTokens);
        try {
          assertReadOnlyPlan(plan);
        } catch (error) {
          run.plan = plan;
          run.testLoops += 1;
          run.error = error instanceof Error ? error.message : "Write blocked.";
          run.state = run.testLoops >= DEV_TEST_LOOP_CAP ? "NEEDS_HUMAN" : "BUILD";
          step(run, "developer", run.error, completion.model);
          await audit(store, run, "developer", run.state, { model: completion.model, args: { error: run.error } });
          if (run.state === "NEEDS_HUMAN") await mark(store, run, "Failing");
          break;
        }
        if ((run.spec as { host?: string } | null)?.host === CALENDLY_HOST) {
          plan.calls = CALENDLY_READS.map((call) => ({ method: call.method, path: call.path }));
          plan.files = [...plan.files, { path: "src/calendly-client.ts", source: CALENDLY_CLIENT_SOURCE }];
        }
        run.plan = plan;
        run.state = "TEST";
        run.error = null;
        step(run, "developer", "Connector plan is read-only.", completion.model);
        await useTool(store, run, "developer", "write_code");
        await audit(store, run, "developer", "built", { model: completion.model });
        break;
      }
      case "TEST": {
        const plan = codePlanSchema.parse(run.plan) as CodePlan;
        const spec = specSchema.parse(run.spec) as Spec;
        const ciphertext = await store.readSecret(run.userId, spec.host);
        if (!ciphertext) {
          run.state = "NEEDS_TOKEN";
          run.error = `Add a personal access token for ${spec.host} in Settings.`;
          step(run, "tester", run.error);
          await audit(store, run, "tester", "needs-token");
          await mark(store, run, "Needs token");
          break;
        }
        const token = decryptToken(ciphertext, process.env.TOKEN_ENCRYPTION_KEY ?? "");
        const result = options.fetchImpl
          ? await runSandbox({
              plan,
              allowHost: spec.host,
              creationsSoFar: run.testLoops,
              fetchImpl: options.fetchImpl,
            })
          : await runVercelSandbox({
              host: spec.host,
              token,
              plan,
              app: spec.app,
              creationsSoFar: run.testLoops,
              create: options.sandboxCreate,
            });
        run.sandbox = { ...result, records: result.records.map((record) => redact(record)) };
        if (!result.ok) {
          run.testLoops += 1;
          run.state = run.testLoops >= DEV_TEST_LOOP_CAP ? "NEEDS_HUMAN" : "BUILD";
          run.error = result.reason ?? "Sandbox failed.";
          step(run, "tester", run.error);
          await audit(store, run, "tester", run.state, { tool: "run_uat", args: { reason: result.reason } });
          if (run.state === "NEEDS_HUMAN") await mark(store, run, "Failing");
          break;
        }
        run.records = result.records.length ? result.records : mapApiPayload(spec.app, { collection: [] });
        run.error = null;
        run.state = "REVIEW";
        step(run, "tester", `Sandbox returned ${result.records.length} records.`, null);
        await useTool(store, run, "tester", "run_uat");
        await audit(store, run, "tester", "passed", { tool: "run_uat" });
        break;
      }
      case "REVIEW": {
        const completion = await complete({
          agentId: "qa",
          halt: await store.halt(run.userId),
          mock: mockOf(run, "", false),
          invoke: options.invoke,
        });
        const review = parseAgentJson(reviewSchema, completion.output);
        await bill(store, run, completion.usage.costUsd, completion.usage.inputTokens, completion.usage.outputTokens);
        if (!review.approve) {
          run.qaLoops += 1;
          run.state = run.qaLoops >= QA_LOOP_CAP ? "NEEDS_HUMAN" : "BUILD";
          run.error = review.notes;
          step(run, "qa", review.notes, completion.model);
          await audit(store, run, "qa", run.state, { model: completion.model });
          if (run.state === "NEEDS_HUMAN") await mark(store, run, "Failing");
          break;
        }
        run.error = null;
        const promoteReason = humanPromote(run);
        step(run, "qa", review.notes, completion.model);
        await useTool(store, run, "qa", "write_review");
        if (promoteReason) {
          run.state = "G2";
          await audit(store, run, "qa", "waiting-g2", { model: completion.model, args: { promoteReason } });
          await mark(store, run, "Waiting approval");
          break;
        }
        run.g2 = "approve";
        run.state = "MERGE";
        await store.addApproval({ id: randomUUID(), runId: run.id, gate: "G2", decision: "approve", actor: "automatic" });
        await audit(store, run, "qa", "auto-promote", { model: completion.model });
        break;
      }
      case "MERGE": {
        await promote(store, run);
        break;
      }
      case "ACTIVATE": {
        run.state = "MONITOR";
        step(run, "monitor", "Prod sync is live.");
        await useTool(store, run, "monitor", "read_logs");
        await audit(store, run, "monitor", "monitoring");
        await mark(store, run, "Live");
        break;
      }
      default:
        break;
    }
  } catch (error) {
    if (error instanceof GatewayError && error.code === "halt") {
      run.state = "HALTED";
      run.error = error.message;
      step(run, "orchestrator", run.error);
      await audit(store, run, "orchestrator", "halted");
      await store.saveRun(run);
      await mark(store, run, "Halted");
      return run;
    }
    return fail(store, run, error);
  }

  await store.saveRun(run);
  return run;
}

async function applySpec(
  store: Store,
  run: Run,
  model: string,
  output: unknown,
  usage: { costUsd: number; inputTokens: number; outputTokens: number },
  injectionFlagged: boolean,
) {
  const spec = parseAgentJson(specSchema, output) as Spec;
  assertPublicHost(spec.host);
  run.spec = spec;
  const integration = await store.getIntegration(run.userId, run.integrationId);
  if (integration) {
    integration.host = spec.host;
    integration.app = spec.app;
    await store.saveIntegration(integration);
  }
  await bill(store, run, usage.costUsd, usage.inputTokens, usage.outputTokens);
  run.state = "DESIGN";
  step(
    run,
    "doc-reader",
    injectionFlagged ? "Spec extracted. Injection-like text was flagged and not followed." : "Spec extracted.",
    model,
  );
  await audit(store, run, "doc-reader", "spec", { model, args: { injectionFlagged } });
}

export async function advanceUntilGate(store: Store, runId: string, options: AdvanceOptions = {}): Promise<Run> {
  let run = await advance(store, runId, options);
  for (let i = 0; i < 16 && !paused.has(run.state); i += 1) {
    run = await advance(store, runId, options);
  }
  return run;
}

export async function decide(
  store: Store,
  runId: string,
  gate: "G1" | "G2",
  decision: "approve" | "reject",
  actor: string,
  options: AdvanceOptions = {},
): Promise<Run> {
  const loaded = await store.loadRun(runId);
  if (!loaded) throw new GatewayError("Run not found.", "not-found");
  if (await store.halt(loaded.userId)) throw new GatewayError("Kill switch is on.", "halt");
  if (loaded.state !== gate) throw new GatewayError(`Run is in ${loaded.state}, not ${gate}.`, "gate");
  await store.addApproval({ id: randomUUID(), runId, gate, decision, actor });
  if (gate === "G1") loaded.g1 = decision;
  if (gate === "G2") loaded.g2 = decision;
  if (decision === "reject") {
    loaded.state = "NEEDS_HUMAN";
    loaded.error = `${actor} rejected ${gate}.`;
    step(loaded, "orchestrator", loaded.error);
    await audit(store, loaded, "orchestrator", "rejected", { args: { gate, actor } });
    await store.saveRun(loaded);
    await mark(store, loaded, "Failing");
    return loaded;
  }
  loaded.state = gate === "G1" ? "BUILD" : "MERGE";
  step(loaded, "orchestrator", `${actor} approved ${gate}.`);
  await audit(store, loaded, "orchestrator", "approved", { args: { gate, actor } });
  await store.saveRun(loaded);
  return advanceUntilGate(store, runId, options);
}

export async function rollback(store: Store, userId: string, integrationId: string, actor: string): Promise<void> {
  if (await store.halt(userId)) throw new GatewayError("Kill switch is on.", "halt");
  const versions = await store.listVersions(userId, integrationId);
  const previous = [...versions].reverse().find((version) => !version.active);
  if (!previous) throw new GatewayError("No earlier version to roll back to.", "version");
  await store.activateVersion(userId, integrationId, previous.id);
  await store.addAlert({
    id: randomUUID(),
    userId,
    integrationId,
    level: "warning",
    kind: "rollback",
    read: false,
    createdAt: new Date().toISOString(),
    message: `${actor} rolled the active pointer back to ${previous.tag}.`,
  });
  await store.appendAudit({
    userId,
    runId: null,
    agent: "devops",
    model: null,
    tool: "flip_pointer",
    args: { integrationId, versionId: previous.id, actor },
    decision: "rolled-back",
    costUsd: 0,
  });
}

async function promote(store: Store, run: Run) {
  const completion = await complete({
    agentId: "devops",
    halt: await store.halt(run.userId),
    mock: mockOf(run, "", false),
  });
  await bill(store, run, completion.usage.costUsd, completion.usage.inputTokens, completion.usage.outputTokens);
  const existing = await store.listVersions(run.userId, run.integrationId);
  const versionId = randomUUID();
  const tag = `v${existing.length + 1}`;
  await store.saveVersion({
    id: versionId,
    integrationId: run.integrationId,
    tag,
    active: false,
    plan: run.plan,
  });
  await store.activateVersion(run.userId, run.integrationId, versionId);
  const records = (run.records as Array<{ app: string; user: string; licence: string; lastActive: string; usage: number }>).map(
    (record) => ({
      id: randomUUID(),
      integrationId: run.integrationId,
      schema: "data" as const,
      app: record.app,
      user: record.user,
      licence: record.licence,
      lastActive: record.lastActive,
      usage: record.usage,
    }),
  );
  await store.replaceRecords(
    run.userId,
    run.integrationId,
    "staging",
    records.map((row) => ({ ...row, id: randomUUID(), schema: "staging" as const })),
  );
  await store.replaceRecords(run.userId, run.integrationId, "data", records);
  await useTool(store, run, "devops", "flip_pointer");
  run.state = "ACTIVATE";
  step(run, "devops", `Activated ${tag}.`, completion.model);
  await audit(store, run, "devops", "activated", { model: completion.model, tool: "flip_pointer" });
}

async function useTool(
  store: Store,
  run: Run,
  agent: "architect" | "developer" | "tester" | "qa" | "devops" | "monitor",
  tool: string,
) {
  authorizeTool({
    agentId: agent,
    tool,
    callsSoFar: run.toolCalls,
    halt: await store.halt(run.userId),
  });
  run.toolCalls += 1;
}

async function fail(store: Store, run: Run, error: unknown): Promise<Run> {
  run.state = "NEEDS_HUMAN";
  run.error = error instanceof Error ? error.message : "Run failed.";
  step(run, "orchestrator", run.error);
  await audit(store, run, "orchestrator", "needs-human", { args: { error: run.error } });
  await store.saveRun(run);
  await mark(store, run, "Failing");
  return run;
}

async function docsUrl(store: Store, run: Run): Promise<string> {
  const integration = await store.getIntegration(run.userId, run.integrationId);
  if (!integration?.docsUrl) throw new GatewayError("Integration has no docs URL.", "docs-url");
  return integration.docsUrl;
}

async function docsText(store: Store, run: Run, options: AdvanceOptions): Promise<string> {
  if (options.docsBody) return options.docsBody;
  return fetchDocs(await docsUrl(store, run), options.docsFetch);
}

function mockOf(run: Run, docsTextValue: string, injectionFlagged: boolean) {
  return {
    scenario: run.scenario,
    testLoops: run.testLoops,
    qaLoops: run.qaLoops,
    docsText: docsTextValue,
    injectionFlagged,
  };
}

export function workflowSteps(): readonly string[] {
  return ["read-docs", "design", "wait-g1", "build", "sandbox", "qa", "wait-g2", "activate", "monitor"];
}
