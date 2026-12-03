"use client";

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

export const PIPELINE = ["Doc read", "Keys", "Plan", "Generate", "Test in sandbox", "PR", "CI", "Merge", "Promote", "Fetching data / Running"] as const;

const DOT: Record<HealthItem["status"], string> = {
  up: "bg-[#12b76a]",
  degraded: "bg-[#f79009]",
  down: "bg-[#f04438]",
  unknown: "bg-[#f79009]",
};

function when(value: string | null) {
  if (!value) return "No check yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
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
  return (
    <div className="flex flex-col gap-4" data-testid="infra-board">
      <section>
        <h2 className="text-sm font-semibold">Component health</h2>
        <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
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
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {endpoints.map((item) => (
              <li key={`${item.name}-${item.target}`} className="flex flex-wrap items-center gap-2">
                <span className={`size-2 rounded-full ${item.status === "up" ? "bg-[#12b76a]" : "bg-[#f79009]"}`} />
                <span className="font-semibold">{item.name}</span>
                <span className="text-muted-foreground">{item.target}</span>
                <span className="text-xs text-muted-foreground">Derived from run events</span>
                <span className="text-xs text-muted-foreground">{item.latencyMs === null ? "Latency not measured" : `${item.latencyMs} ms from the sandbox log`}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section data-testid="infra-matrix">
        <h2 className="text-sm font-semibold">Integrations across the pipeline</h2>
        {rows.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">No integrations yet.</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr>
                  <th className="px-2 py-1 font-semibold">Integration</th>
                  {PIPELINE.map((phase) => (
                    <th key={phase} className="px-2 py-1 font-semibold">{phase}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <th className="px-2 py-2 text-sm font-semibold">{row.name}</th>
                    {PIPELINE.map((phase) => {
                      const current = phase === row.phase;
                      return (
                        <td key={phase} className="px-2 py-2">
                          {current ? (
                            <span className="rounded-full bg-tint px-2 py-0.5 font-semibold text-primary" data-testid={`matrix-${row.id}`}>
                              {row.live ? "Live" : "Now"}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">.</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function IntegrationPipeline({
  phase,
  activity,
  chips,
}: {
  phase: string;
  activity: string;
  chips: Array<{ id: string; name: string; status: HealthItem["status"] }>;
}) {
  const current = PIPELINE.includes(phase as (typeof PIPELINE)[number]) ? phase : "Doc read";
  return (
    <div data-testid="integration-pipeline">
      <p className="text-sm font-semibold" data-testid="pipeline-now">{activity}</p>
      <ol className="mt-2 flex gap-1 overflow-x-auto pb-1">
        {PIPELINE.map((item) => (
          <li
            key={item}
            data-testid={`pipeline-${item}`}
            className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold ${item === current ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
          >
            {item}
          </li>
        ))}
      </ol>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {chips.map((chip) => (
          <li key={chip.id} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold">
            <span className={`size-2 rounded-full ${DOT[chip.status]}`} />
            {chip.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function phaseFor(status: string | null | undefined, state: string | null | undefined): string {
  if (status === "Live" || state === "MONITOR") return "Fetching data / Running";
  if (state === "G2" || state === "ACTIVATE") return "Promote";
  if (state === "MERGE") return "PR";
  if (state === "REVIEW") return "CI";
  if (state === "TEST") return "Test in sandbox";
  if (state === "BUILD") return "Generate";
  if (state === "G1" || state === "DESIGN" || status === "Waiting approval") return "Plan";
  if (state === "NEEDS_TOKEN" || status === "Needs token") return "Keys";
  return "Doc read";
}

export function activityFor(phase: string, logs: string[]): string {
  const page = [...logs].reverse().map((line) => line.match(/page (\d+)/i)?.[1]).find(Boolean);
  if (phase === "Fetching data / Running") return page ? `Fetching users, page ${page}` : "Fetching data";
  if (phase === "Test in sandbox") return page ? `Running the sandbox, page ${page}` : "Running the sandbox";
  if (phase === "Generate") return "Writing pagination";
  if (phase === "Keys") return "Waiting for the keys from the docs";
  if (phase === "Plan") return "Waiting for plan approval";
  if (phase === "PR") return "Pull request is open";
  if (phase === "CI") return "Waiting on CI";
  if (phase === "Merge") return "Waiting to merge";
  if (phase === "Promote") return "Waiting to promote";
  return "Reading the docs";
}
