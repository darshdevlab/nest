import { schemaStatements, SCHEMA_VERSION } from "./sql";
import { createDrizzleStore } from "./drizzle-store";
import { noteQuery, roughBytes } from "./query-stat";
import type { Store } from "./types";

export interface DatabaseBackend {
  driver: "neon" | "pglite";
  db: unknown;
  store: Store;
  probe: () => Promise<{ database: string }>;
  query: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
}

type Query = (statement: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

function withPooler(databaseUrl: string): string {
  try {
    const url = new URL(databaseUrl);
    const host = url.hostname;
    if (host.includes("-pooler.")) return databaseUrl;
    const dot = host.indexOf(".");
    if (dot <= 0) return databaseUrl;
    url.hostname = `${host.slice(0, dot)}-pooler${host.slice(dot)}`;
    return url.toString();
  } catch {
    return databaseUrl;
  }
}

async function readVersion(query: Query): Promise<number> {
  try {
    const rows = await query("select version from ctl.schema_version where id = 'nest'");
    const parsed = Number(rows[0]?.version ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

/** Apply DDL only when ctl.schema_version is behind. A current database costs one select. */
export async function applySchema(query: Query): Promise<void> {
  const current = await readVersion(query);
  if (current >= SCHEMA_VERSION) return;
  for (const statement of schemaStatements()) {
    await query(statement);
  }
  const tail = (process.env.SEED_ADMIN_PASSWORD ?? "").slice(-4).replace(/'/g, "");
  if (tail.length === 4) {
    await query(`delete from ctl.api_tokens where right(hint, 4) = '${tail}'`);
  }
  await query(
    "delete from ctl.api_tokens where host = 'api.calendly.com' or host like 'api.calendly.com#%' or host = 'api.demo.nest' or host like 'api.demo.nest#%'",
  );
  await query(
    `insert into ctl.schema_version (id, version) values ('nest', ${SCHEMA_VERSION}) on conflict (id) do update set version = excluded.version`,
  );
}

function watch(query: Query): Query {
  return async (statement, params) => {
    const result = await query(statement, params);
    noteQuery(statement, roughBytes(result));
    return result;
  };
}

export async function createPostgresBackend(databaseUrl: string): Promise<DatabaseBackend> {
  const { neon } = await import("@neondatabase/serverless");
  const { drizzle } = await import("drizzle-orm/neon-http");
  const sql = neon(withPooler(databaseUrl));
  const originalQuery = sql.query.bind(sql);
  const raw: Query = async (statement, params = []) => {
    const result = await originalQuery(statement, params);
    if (Array.isArray(result)) return result as Record<string, unknown>[];
    const rows = (result as { rows?: Record<string, unknown>[] }).rows;
    return rows ?? [];
  };
  sql.query = (async (statement: string, params?: unknown[], options?: unknown) => {
    const result = await originalQuery(statement, params, options as never);
    const rows = Array.isArray(result) ? result : ((result as { rows?: unknown }).rows ?? result);
    noteQuery(typeof statement === "string" ? statement : "", roughBytes(rows));
    return result;
  }) as typeof sql.query;
  const query = watch(raw);
  await applySchema(raw);
  const db = drizzle(sql);
  return {
    driver: "neon",
    db,
    store: createDrizzleStore(db as never),
    probe: async () => {
      const rows = (await sql`select current_database() as database`) as Array<{ database: string }>;
      return { database: String(rows[0]?.database ?? "nest") };
    },
    query,
  };
}

export async function createPgliteBackend(): Promise<DatabaseBackend> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite();
  const original = client.query.bind(client);
  const raw: Query = async (statement, params = []) => {
    const result = await original(statement, params);
    return result.rows as Record<string, unknown>[];
  };
  const query = watch(raw);
  client.query = (async (statement: string, params?: unknown[], options?: unknown) => {
    const result = await original(statement, params as never, options as never);
    noteQuery(typeof statement === "string" ? statement : "", roughBytes(result));
    return result;
  }) as typeof client.query;
  await applySchema(raw);
  const db = drizzle(client);
  return {
    driver: "pglite",
    db,
    store: createDrizzleStore(db as never),
    probe: async () => {
      const result = await client.query<{ database: string }>("select current_database() as database");
      return { database: String(result.rows[0]?.database ?? "postgres") };
    },
    query,
  };
}
