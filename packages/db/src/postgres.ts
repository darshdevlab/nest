import { schemaStatements } from "./sql";
import { createDrizzleStore } from "./drizzle-store";
import type { Store } from "./types";

export interface DatabaseBackend {
  driver: "neon" | "pglite";
  db: unknown;
  store: Store;
  probe: () => Promise<{ database: string }>;
  query: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
}

async function apply(query: (statement: string) => Promise<unknown>): Promise<void> {
  for (const statement of schemaStatements()) {
    await query(statement);
  }
}

export async function createPostgresBackend(databaseUrl: string): Promise<DatabaseBackend> {
  const { neon } = await import("@neondatabase/serverless");
  const { drizzle } = await import("drizzle-orm/neon-http");
  const sql = neon(databaseUrl);
  await apply((statement) => sql.query(statement));
  const db = drizzle(sql);
  return {
    driver: "neon",
    db,
    store: createDrizzleStore(db as never),
    probe: async () => {
      const rows = (await sql`select current_database() as database`) as Array<{ database: string }>;
      return { database: String(rows[0]?.database ?? "nest") };
    },
    query: async (text, params = []) => {
      const result = await sql.query(text, params);
      if (Array.isArray(result)) return result as Record<string, unknown>[];
      const rows = (result as { rows?: Record<string, unknown>[] }).rows;
      return rows ?? [];
    },
  };
}

export async function createPgliteBackend(): Promise<DatabaseBackend> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite();
  await apply((statement) => client.exec(statement));
  const db = drizzle(client);
  return {
    driver: "pglite",
    db,
    store: createDrizzleStore(db as never),
    probe: async () => {
      const result = await client.query<{ database: string }>("select current_database() as database");
      return { database: String(result.rows[0]?.database ?? "postgres") };
    },
    query: async (text, params = []) => {
      const result = await client.query<Record<string, unknown>>(text, params);
      return result.rows;
    },
  };
}
