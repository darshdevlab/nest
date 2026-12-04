"use client";

import { InfraDiagram, StageProgress } from "@/components/infra-diagram";
import { formatSync, formatWhen } from "@/lib/format";

export interface HealthItem {
  id: string;
  name: string;
  status: "up" | "degraded" | "down" | "unknown";
  source: "live" | "derived";
  checkedAt: string | null;
  latencyMs: number | null;
  lastError: string | null;
  detail: string;
}

export interface MatrixRow {
  id: string;
  name: string;
  phase: string;
  live: boolean;
}

export interface EndpointHealth {
  name: string;
  target: string;
  status: "up" | "unknown";
  source: "derived";
  latencyMs: number | null;
}

export const PIPELINE = ["Doc read", "Keys", "Plan", "Generate", "Test in sandbox", "PR", "CI", "Merge", "Promote", "Watching production"] as const;

const DOT: Record<HealthItem["status"], string> = {
  up: "bg-[#12b76a]",
  degraded: "bg-[#f79009]",
  down: "bg-[#f04438]",
  unknown: "bg-[#f79009]",
};

function when(value: string | null) {
  if (!value) return "No check yet";
  return formatWhen(value, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) || value;
}

export function InfraBoard({
  health,
  endpoints,
  rows,
}: {
  health: HealthItem[];
  endpoints: EndpointHealth[];
  rows: MatrixRow[];
}) {
  const grouped = new Map<string, EndpointHealth[]>();
  for (const endpoint of endpoints) {
    const list = grouped.get(endpoint.name) ?? [];
    list.push(endpoint);
    grouped.set(endpoint.name, list);
  }
  return (
    <div className="flex w-full min-w-0 flex-col gap-4" data-testid="infra-board">
      <InfraDiagram health={health} rows={rows} />
      <section>
        <h2 className="text-sm font-semibold">Component health</h2>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {health.map((item) => (
            <article key={item.id} className="rounded-xl border border-border bg-card px-3 py-2" data-testid={`health-${item.id}`}>
              <div className="flex items-center gap-2">
                <span className={`size-2.5 rounded-full ${DOT[item.status]}`} aria-hidden="true" />
                <h3 className="text-sm font-semibold">{item.name}</h3>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{item.source === "live" ? "Live check" : "Derived from run events"}</p>
              <p className="text-xs text-muted-foreground">{when(item.checkedAt)}</p>
              <p className="text-xs text-muted-foreground">{item.latencyMs === null ? "Latency not measured" : `${item.latencyMs} ms`}</p>
              <p className="text-xs text-muted-foreground">{item.lastError ?? item.detail}</p>
            </article>
          ))}
        </div>
      </section>
      <section data-testid="endpoint-health">
        <h2 className="text-sm font-semibold">Endpoint health</h2>
        {endpoints.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">No endpoint check yet.</p>
        ) : (
          <div className="mt-2 flex flex-col gap-2">
            {[...grouped.entries()].map(([name, items]) => (
              <details key={name} className="rounded-xl border border-border px-3 py-2" open>
                <summary className="cursor-pointer text-sm font-semibold">{name}</summary>
                <ul className="mt-2 flex flex-col gap-1 text-sm">
                  {items.map((item) => (
                    <li key={item.target} className="flex flex-wrap items-center gap-2">
                      <span className={`size-2 rounded-full ${item.status === "up" ? "bg-[#12b76a]" : "bg-[#f79009]"}`} />
                      <span className="text-muted-foreground">{item.target}</span>
                      <span className="text-xs text-muted-foreground">Derived from run events</span>
                      <span className="text-xs text-muted-foreground">{item.latencyMs === null ? "Latency not measured" : `${item.latencyMs} ms from the sandbox log`}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        )}
      </section>
      <StageProgress rows={rows} />
    </div>
  );
}

export function IntegrationPipeline({
  name,
  phase,
  activity,
  health,
  rowsSoFar,
  lastSync,
  nextSync,
}: {
  name: string;
  phase: string;
  activity: string;
  health: HealthItem[];
  rowsSoFar: number;
  lastSync: string | null;
  nextSync: string;
}) {
  const current = PIPELINE.includes(phase as (typeof PIPELINE)[number]) ? phase : "Doc read";
  const row = { id: "this", name, phase: current, live: current === "Watching production" };
  return (
    <div className="flex flex-col gap-4" data-testid="integration-pipeline">
      <section className="rounded-2xl border border-border bg-card p-4">
        <p className="text-xs font-semibold text-primary">Now</p>
        <h2 className="text-lg font-semibold" data-testid="pipeline-now">{activity}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{current}</p>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-muted-foreground">Rows so far</dt>
            <dd className="font-semibold">{rowsSoFar}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Elapsed</dt>
            <dd className="font-semibold">Not recorded</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last sync</dt>
            <dd className="font-semibold">{lastSync ? formatSync(lastSync) : "Not synced yet"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Next sync</dt>
            <dd className="font-semibold">{nextSync || "After promotion"}</dd>
          </div>
        </dl>
      </section>
      <InfraDiagram health={health} rows={[row]} activity={activity} />
      <ul className="flex flex-col gap-2">
        {health.map((item) => (
          <li key={item.id} className="rounded-xl border border-border px-3 py-2 text-sm">
            <div className="flex items-center gap-2">
              <span className={`size-2.5 rounded-full ${DOT[item.status]}`} />
              <span className="font-semibold">{item.name}</span>
              <span className="text-xs text-muted-foreground">{item.source === "live" ? "Live check" : "Derived from run events"}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{item.detail}</p>
            <p className="text-xs text-muted-foreground">{item.latencyMs === null ? "Latency not measured" : `${item.latencyMs} ms`}</p>
            <p className="text-xs text-muted-foreground">{item.lastError ?? (item.status === "unknown" ? "Idle" : item.source === "derived" ? item.detail : "No error")}</p>
          </li>
        ))}
      </ul>
      <StageProgress rows={[row]} />
    </div>
  );
}

export function phaseFor(status: string | null | undefined, state: string | null | undefined, hasPullRequest = false): string {
  if (!hasPullRequest && (status === "Waiting for GitHub" || state === "NEEDS_GITHUB" || state === "MONITOR" || state === "G2" || state === "MERGE" || state === "ACTIVATE")) return "Waiting for GitHub";
  if (hasPullRequest && (status === "Live" || state === "MONITOR")) return "Watching production";
  if (state === "G2" || state === "ACTIVATE") return "Promote";
  if (state === "MERGE") return "Merge";
  if (state === "REVIEW") return "CI";
  if (state === "TEST") return "Test in sandbox";
  if (state === "BUILD") return "Generate";
  if (state === "G1" || state === "DESIGN" || status === "Waiting approval") return "Plan";
  if (state === "NEEDS_TOKEN" || status === "Needs token") return "Keys";
  if (state === "INTAKE" || status === "Starting" || !state) return "Starting";
  return "Starting";
}

export function activityFor(phase: string, logs: string[], state?: string | null): string {
  const page = [...logs].reverse().map((line) => line.match(/page (\d+)/i)?.[1]).find(Boolean);
  if (phase === "Watching production") return "Watching production";
  if (phase === "Fetching data / Running") return page ? `Fetching users, page ${page}` : "Fetching data";
  if (phase === "Test in sandbox") return page ? `Running the sandbox, page ${page}` : "Running the sandbox";
  if (phase === "Generate") return "Writing the client";
  if (phase === "Keys") return "Waiting for the keys from the docs";
  if (phase === "Plan") return "Waiting for plan approval";
  if (phase === "Waiting for GitHub" || phase === "PR") return state === "MERGE" ? "Pull request is open" : "Waiting for GitHub access to open the pull request";
  if (phase === "CI") return "Waiting on CI";
  if (phase === "Merge") return "Waiting to merge";
  if (phase === "Promote") return "Waiting to promote";
  if (phase === "Starting") return "Waiting to start";
  return "Waiting to start";
}
