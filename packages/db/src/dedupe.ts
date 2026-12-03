import type { Integration } from "./types";

const RANK: Record<string, number> = {
  Live: 50,
  Building: 40,
  "Waiting approval": 30,
  Failing: 20,
  "Needs token": 10,
  Halted: 0,
};

export function integrationKey(row: Pick<Integration, "name" | "app" | "host">): string {
  const name = (row.name || row.app).trim().toLowerCase();
  return `${name}|${row.app.trim().toLowerCase()}|${row.host.trim().toLowerCase()}`;
}

/** One row per name, service, and host. A different name keeps a second copy of the same service. */
export function dedupeIntegrations<T extends Pick<Integration, "id" | "name" | "app" | "host" | "status" | "lastSync">>(rows: T[]): T[] {
  const best = new Map<string, T>();
  for (const row of rows) {
    const key = integrationKey(row);
    const current = best.get(key);
    if (!current || prefer(row, current)) best.set(key, row);
  }
  return [...best.values()];
}

function prefer<T extends Pick<Integration, "id" | "status" | "lastSync">>(next: T, current: T): boolean {
  const rank = (RANK[next.status] ?? 0) - (RANK[current.status] ?? 0);
  if (rank !== 0) return rank > 0;
  const nextSync = next.lastSync ?? "";
  const currentSync = current.lastSync ?? "";
  if (nextSync !== currentSync) return nextSync > currentSync;
  return next.id > current.id;
}
