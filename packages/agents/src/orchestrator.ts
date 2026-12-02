import { randomUUID } from "node:crypto";
import type { Store, Run, Scenario, DataRecord } from "@nest/db";
import {
  DEV_TEST_LOOP_CAP,
  QA_LOOP_CAP,
  GatewayError,
  assertReadOnlyPlan,
  assertRegisteredHost,
  charge,
  chargeTokens,
  codePlanSchema,
  designSchema,
  inspectDocs,
  parseAgentJson,
  redact,
  reviewSchema,
  specSchema,
  authorizeTool,
  type CodePlan,
  type Spec,
} from "@nest/gateway";
import { calendlyFixture, mapCalendlyUser, paginate, runSandbox, type FetchLike } from "@nest/sandbox";
import { complete } from "./llm";

export const CALENDLY_DOCS = `Calendly API v2
GET https://api.calendly.com/users
GET https://api.calendly.com/scheduled_events
Auth: Bearer token. Pagination: page_token cursor.
`;

export const REGISTERED_HOST = "api.calendly.com";

export interface AdvanceOptions {
  docsBody?: string;
  fetchImpl?: FetchLike;
  invoke?: (model: string) => Promise<unknown>;
}

function emptyRun(integrationId: string, scenario: Scenario, mode: "auto" | "manual"): Run {
  return {
    id: randomUUID(),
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
    steps: [],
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
      integrationId: run.integrationId,
      level: "warning",
      message: `Run ${run.id} is past 80% of the $5 cap ($${run.costUsd.toFixed(2)}).`,
    });
  }
}

export async function startRun(
  store: Store,
  input: { app: string; docsUrl: string; scenario?: Scenario; mode?: "auto" | "manual"; owner: string },
): Promise<Run> {
  const integrationId = randomUUID();
  const baselineId = randomUUID();
  await store.saveIntegration({
    id: integrationId,
    app: input.app,
    docsUrl: input.docsUrl,
    status: "Building",
    owner: input.owner,
    lastSync: "—",
    host: REGISTERED_HOST,
    activeVersionId: baselineId,
  });
  await store.saveVersion({
    id: baselineId,
    integrationId,
    tag: "v0",
    active: true,
    plan: { calls: [] },
  });
  const run = emptyRun(integrationId, input.scenario ?? "happy", input.mode ?? "auto");
  await store.saveRun(run);
  return run;
}

export async function advance(store: Store, runId: string, options: AdvanceOptions = {}): Promise<Run> {
  const run = await store.getRun(runId);
  if (!run) throw new GatewayError("Run not found.", "not-found");
  if (await store.halt()) {
    run.state = "HALTED";
    run.error = "Kill switch is on.";
    step(run, "orchestrator", run.error);
    await audit(store, run, "orchestrator", "halted");
    await store.saveRun(run);
    const integration = await store.getIntegration(run.integrationId);
    if (integration) {
      integration.status = "Halted";
      await store.saveIntegration(integration);
    }
    return run;
  }
  if (run.state === "G1" || run.state === "G2" || run.state === "HALTED" || run.state === "MONITOR" || run.state === "NEEDS_HUMAN") {
    return run;
  }

  try {
    switch (run.state) {
      case "INTAKE": {
        const docs = inspectDocs(await docsUrl(store, run), options.docsBody ?? CALENDLY_DOCS);
        const completion = await complete({
          agentId: "doc-reader",
          halt: await store.halt(),
          mock: mockOf(run, docs.text, docs.injectionFlagged),
          invoke: options.invoke,
        });
        await applySpec(store, run, completion.model, completion.output, completion.usage, docs.injectionFlagged);
        break;
      }
      case "DESIGN": {
        const completion = await complete({
          agentId: "architect",
          halt: await store.halt(),
          mock: mockOf(run, "", false),
          invoke: options.invoke,
        });
        const design = parseAgentJson(designSchema, completion.output);
        run.design = design;
        await bill(store, run, completion.usage.costUsd, completion.usage.inputTokens, completion.usage.outputTokens);
        run.state = run.mode === "manual" ? "G1" : "BUILD";
        step(run, "architect", "TRD, HLD and LLD are ready.", completion.model);
        await useTool(store, run, "architect", "write_design");
        await audit(store, run, "architect", run.state, { model: completion.model });
        break;
      }
      case "BUILD": {
        const completion = await complete({
          agentId: "developer",
          halt: await store.halt(),
          mock: mockOf(run, "", false),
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
          break;
        }
        run.plan = plan;
        run.state = "TEST";
        step(run, "developer", "Connector plan is read-only.", completion.model);
        await useTool(store, run, "developer", "write_code");
        await audit(store, run, "developer", "built", { model: completion.model });
        break;
      }
      case "TEST": {
        const plan = codePlanSchema.parse(run.plan) as CodePlan;
        const result = await runSandbox({
          plan,
          allowHost: REGISTERED_HOST,
          creationsSoFar: run.testLoops,
          fetchImpl: options.fetchImpl ?? defaultFetch,
        });
        run.sandbox = result;
        if (!result.ok) {
          run.testLoops += 1;
          run.state = run.testLoops >= DEV_TEST_LOOP_CAP ? "NEEDS_HUMAN" : "BUILD";
          run.error = result.reason ?? "Sandbox failed.";
          step(run, "tester", run.error);
          await audit(store, run, "tester", run.state, { tool: "run_uat", args: { reason: result.reason } });
          break;
        }
        const records = await paginate((cursor) => Promise.resolve(calendlyFixture(cursor)));
        run.records = records.map(mapCalendlyUser);
        run.error = null;
        run.state = "REVIEW";
        step(run, "tester", `Sandbox passed with ${result.records.length} live records.`, null);
        await useTool(store, run, "tester", "run_uat");
        await audit(store, run, "tester", "passed", { tool: "run_uat" });
        break;
      }
      case "REVIEW": {
        const completion = await complete({
          agentId: "qa",
          halt: await store.halt(),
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
          break;
        }
        run.error = null;
        run.state = "G2";
        step(run, "qa", review.notes, completion.model);
        await useTool(store, run, "qa", "write_review");
        await audit(store, run, "qa", "waiting-g2", { model: completion.model });
        break;
      }
      case "MERGE": {
        await promote(store, run);
        break;
      }
      case "ACTIVATE": {
        run.state = "MONITOR";
        step(run, "monitor", "Prod sync is healthy.");
        await useTool(store, run, "monitor", "read_logs");
        await audit(store, run, "monitor", "monitoring");
        const integration = await store.getIntegration(run.integrationId);
        if (integration) {
          integration.status = "Live";
          integration.lastSync = "just now";
          await store.saveIntegration(integration);
        }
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
  assertRegisteredHost(spec.host, REGISTERED_HOST);
  run.spec = spec;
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
  for (let i = 0; i < 12 && !isPaused(run.state); i += 1) {
    run = await advance(store, runId, options);
  }
  return run;
}

function isPaused(state: Run["state"]): boolean {
  return state === "G1" || state === "G2" || state === "HALTED" || state === "MONITOR" || state === "NEEDS_HUMAN";
}

export async function decide(
  store: Store,
  runId: string,
  gate: "G1" | "G2",
  decision: "approve" | "reject",
  actor: string,
): Promise<Run> {
  if (await store.halt()) throw new GatewayError("Kill switch is on.", "halt");
  const run = await store.getRun(runId);
  if (!run) throw new GatewayError("Run not found.", "not-found");
  if (run.state !== gate) throw new GatewayError(`Run is in ${run.state}, not ${gate}.`, "gate");
  await store.addApproval({ id: randomUUID(), runId, gate, decision, actor });
  if (gate === "G1") run.g1 = decision;
  if (gate === "G2") run.g2 = decision;
  if (decision === "reject") {
    run.state = "NEEDS_HUMAN";
    run.error = `${actor} rejected ${gate}.`;
    step(run, "orchestrator", run.error);
    await audit(store, run, "orchestrator", "rejected", { args: { gate, actor } });
    await store.saveRun(run);
    return run;
  }
  run.state = gate === "G1" ? "BUILD" : "MERGE";
  step(run, "orchestrator", `${actor} approved ${gate}.`);
  await audit(store, run, "orchestrator", "approved", { args: { gate, actor } });
  await store.saveRun(run);
  return advanceUntilGate(store, runId);
}

export async function rollback(store: Store, integrationId: string, actor: string): Promise<void> {
  if (await store.halt()) throw new GatewayError("Kill switch is on.", "halt");
  const versions = await store.listVersions(integrationId);
  const previous = [...versions].reverse().find((version) => !version.active) ?? versions[0];
  if (!previous) throw new GatewayError("No version to roll back to.", "version");
  await store.activateVersion(integrationId, previous.id);
  await store.addAlert({
    id: randomUUID(),
    integrationId,
    level: "warning",
    message: `${actor} rolled the active pointer back to ${previous.tag}.`,
  });
  await store.appendAudit({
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
    halt: await store.halt(),
    mock: mockOf(run, "", false),
  });
  await bill(store, run, completion.usage.costUsd, completion.usage.inputTokens, completion.usage.outputTokens);
  const versionId = randomUUID();
  const tag = `v${(await store.listVersions(run.integrationId)).length}`;
  await store.saveVersion({
    id: versionId,
    integrationId: run.integrationId,
    tag,
    active: false,
    plan: run.plan,
  });
  await store.activateVersion(run.integrationId, versionId);
  const records = (run.records as Array<Pick<DataRecord, "app" | "user" | "licence" | "lastActive" | "usage">>).map(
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
    run.integrationId,
    "staging",
    records.map((row) => ({ ...row, schema: "staging" as const })),
  );
  await store.replaceRecords(
    run.integrationId,
    "data",
    records.map((row) => ({ ...row, id: randomUUID(), schema: "data" })),
  );
  await useTool(store, run, "devops", "flip_pointer");
  run.state = "ACTIVATE";
  step(run, "devops", `Activated ${tag}.`, completion.model);
  await audit(store, run, "devops", "activated", { model: completion.model, tool: "flip_pointer" });
}

async function useTool(store: Store, run: Run, agent: "architect" | "developer" | "tester" | "qa" | "devops" | "monitor", tool: string) {
  authorizeTool({
    agentId: agent,
    tool,
    callsSoFar: run.toolCalls,
    halt: await store.halt(),
  });
  run.toolCalls += 1;
}

async function fail(store: Store, run: Run, error: unknown): Promise<Run> {
  run.state = "NEEDS_HUMAN";
  run.error = error instanceof Error ? error.message : "Run failed.";
  step(run, "orchestrator", run.error);
  await audit(store, run, "orchestrator", "needs-human", { args: { error: run.error } });
  await store.saveRun(run);
  const integration = await store.getIntegration(run.integrationId);
  if (integration) {
    integration.status = "Failing";
    await store.saveIntegration(integration);
  }
  return run;
}

async function docsUrl(store: Store, run: Run): Promise<string> {
  const integration = await store.getIntegration(run.integrationId);
  if (!integration?.docsUrl) throw new GatewayError("Integration has no docs URL.", "docs-url");
  return integration.docsUrl;
}

function mockOf(run: Run, docsText: string, injectionFlagged: boolean) {
  return {
    scenario: run.scenario,
    testLoops: run.testLoops,
    qaLoops: run.qaLoops,
    docsText,
    injectionFlagged,
  };
}

const defaultFetch: FetchLike = async () => ({
  status: 200,
  headers: { get: () => null },
  json: async () => ({
    collection: [
      {
        email: "ada@acme.com",
        organization: "Acme",
        updated_at: "2026-12-01T10:00:00Z",
        event_count: 12,
      },
      {
        email: "grace@acme.com",
        organization: "Acme",
        updated_at: "2026-11-02T10:00:00Z",
        event_count: 0,
      },
    ],
  }),
});

export function workflowSteps(): readonly string[] {
  return ["read-docs", "design", "build", "sandbox", "qa", "wait-g1", "wait-g2", "activate", "monitor"];
}
