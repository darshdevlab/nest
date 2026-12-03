import { AsyncLocalStorage } from "node:async_hooks";

export interface QueryStat {
  queries: number;
  writes: number;
  bytes: number;
}

const storage = new AsyncLocalStorage<QueryStat>();

const WRITE = /^\s*(insert|update|delete|alter|create|drop|do|truncate)\b/i;

export function noteQuery(text: string, bytes: number): void {
  const stat = storage.getStore();
  if (!stat) return;
  stat.queries += 1;
  if (WRITE.test(text)) stat.writes += 1;
  stat.bytes += bytes;
}

export function runWithQueryStat<T>(fn: (stat: QueryStat) => Promise<T>): Promise<T> {
  const stat: QueryStat = { queries: 0, writes: 0, bytes: 0 };
  return storage.run(stat, () => fn(stat));
}

export function roughBytes(value: unknown): number {
  if (value == null) return 0;
  const rows = (value as { rows?: unknown }).rows ?? value;
  try {
    return JSON.stringify(rows).length;
  } catch {
    return 0;
  }
}
