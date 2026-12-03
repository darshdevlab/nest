import { SANDBOX_LIMITS, type CodePlan } from "@nest/gateway";
import { mapApiPayload, rejectWrite, type SandboxResult } from "./index";

export interface SandboxHandle {
  networkPolicy: unknown;
  env: Record<string, string>;
  run(script: string): Promise<{ stdout: string; stderr: string; exitCode: number }>;
  stop(): Promise<void>;
}

const RUNNER = `
const host = process.env.ALLOW_HOST;
const plan = JSON.parse(process.env.PLAN_JSON);
const logs = [];
const bodies = [];
const seen = new Set();
for (const call of plan.calls) {
  const method = String(call.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    console.log(JSON.stringify({ ok: false, reason: "write", logs, bodies }));
    process.exit(0);
  }
  let cursor = null;
  for (let page = 0; page < 20; page += 1) {
    const url = new URL(call.path, "https://" + host);
    if (url.hostname !== host) {
      console.log(JSON.stringify({ ok: false, reason: "egress " + url.hostname, logs, bodies }));
      process.exit(0);
    }
    if (cursor) url.searchParams.set("page_token", cursor);
    const response = await fetch(url, { method, signal: AbortSignal.timeout(20000) });
    const text = await response.text();
    logs.push(response.status + " " + method + " " + url.pathname);
    let json = null;
    try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 500) }; }
    bodies.push(json);
    if (response.status === 401 || response.status === 403) {
      console.log(JSON.stringify({ ok: false, reason: "Customer API returned " + response.status + ".", logs, bodies }));
      process.exit(0);
    }
    if (response.status === 429) {
      console.log(JSON.stringify({ ok: false, reason: "Customer API returned 429.", logs, bodies }));
      process.exit(0);
    }
    if (response.status >= 400) {
      console.log(JSON.stringify({ ok: false, reason: "Customer API returned " + response.status + ".", logs, bodies }));
      process.exit(0);
    }
    const next = json && json.pagination ? json.pagination.next_page_token : null;
    if (!next) break;
    if (seen.has(next)) {
      console.log(JSON.stringify({ ok: false, reason: "Cursor loop at " + next + ".", logs, bodies }));
      process.exit(0);
    }
    seen.add(next);
    cursor = next;
  }
}
console.log(JSON.stringify({ ok: true, logs, bodies }));
`;

export async function runVercelSandbox(input: {
  host: string;
  token: string;
  plan: CodePlan;
  app: string;
  creationsSoFar: number;
  create?: (options: {
    timeout: number;
    resources: { vcpus: number };
    networkPolicy: unknown;
  }) => Promise<SandboxHandle>;
}): Promise<SandboxResult> {
  if (input.creationsSoFar >= SANDBOX_LIMITS.maxCreationsPerRun) {
    return { ok: false, reason: "Sandbox creation cap reached for this run.", records: [], logs: [], creations: input.creationsSoFar };
  }
  for (const call of input.plan.calls) {
    try {
      rejectWrite(call.method, call.path);
    } catch (error) {
      return {
        ok: false,
        reason: error instanceof Error ? error.message : "write",
        records: [],
        logs: [],
        creations: input.creationsSoFar,
      };
    }
  }
  const networkPolicy = {
    allow: {
      [input.host]: [
        {
          match: { method: ["GET", "HEAD"] },
          transform: [{ headers: { authorization: `Bearer ${input.token}` } }],
        },
        {
          response: {
            statusCode: 403,
            body: "Only GET and HEAD are allowed.",
            contentType: "text/plain",
          },
        },
      ],
    },
  };
  const onVercel = process.env.VERCEL === "1";
  if (!input.create && !onVercel && !process.env.VERCEL_OIDC_TOKEN && !process.env.VERCEL_TOKEN) {
    return {
      ok: false,
      reason: "Vercel Sandbox credentials are not available.",
      records: [],
      logs: [],
      creations: input.creationsSoFar + 1,
    };
  }
  const create = input.create ?? createVercelSandbox;
  let sandbox: SandboxHandle | null = null;
  try {
    sandbox = await create({
      timeout: SANDBOX_LIMITS.timeoutMs,
      resources: { vcpus: SANDBOX_LIMITS.vcpu },
      networkPolicy,
    });
    if (Object.values(sandbox.env).some((value) => value.includes(input.token))) {
      return { ok: false, reason: "Token leaked into the sandbox environment.", records: [], logs: [], creations: input.creationsSoFar + 1 };
    }
    const script = RUNNER.replace("process.env.ALLOW_HOST", JSON.stringify(input.host)).replace(
      "process.env.PLAN_JSON",
      JSON.stringify(JSON.stringify(input.plan)),
    );
    const result = await sandbox.run(script);
    if (result.stdout.includes(input.token) || result.stderr.includes(input.token)) {
      return { ok: false, reason: "Token leaked into sandbox logs.", records: [], logs: [], creations: input.creationsSoFar + 1 };
    }
    const parsed = JSON.parse(result.stdout || "{}") as {
      ok?: boolean;
      reason?: string;
      logs?: string[];
      bodies?: unknown[];
    };
    const records = (parsed.bodies ?? []).flatMap((body) => mapApiPayload(input.app, body));
    return {
      ok: Boolean(parsed.ok),
      reason: parsed.reason,
      records,
      logs: parsed.logs ?? [],
      creations: input.creationsSoFar + 1,
    };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Sandbox failed.",
      records: [],
      logs: [],
      creations: input.creationsSoFar + 1,
    };
  } finally {
    await sandbox?.stop();
  }
}

async function createVercelSandbox(options: {
  timeout: number;
  resources: { vcpus: number };
  networkPolicy: unknown;
}): Promise<SandboxHandle> {
  const { Sandbox } = await import("@vercel/sandbox");
  const box = await Sandbox.create({
    timeout: options.timeout,
    resources: options.resources,
    persistent: false,
    networkPolicy: options.networkPolicy as never,
  });
  return {
    networkPolicy: options.networkPolicy,
    env: {},
    async run(script: string) {
      await box.writeFiles([{ path: "/vercel/sandbox/runner.mjs", content: Buffer.from(script) }]);
      const finished = await box.runCommand("node", ["/vercel/sandbox/runner.mjs"], {
        timeoutMs: 120_000,
      });
      return {
        stdout: await finished.stdout(),
        stderr: await finished.stderr(),
        exitCode: finished.exitCode,
      };
    },
    async stop() {
      await box.stop();
      await box.delete({ deleteOrphanSnapshots: true } as never).catch(() => undefined);
    },
  };
}
