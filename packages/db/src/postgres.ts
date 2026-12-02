import { schemaStatements } from "./sql";
import { createDrizzleStore } from "./drizzle-store";
import type { Store } from "./types";

export interface DatabaseBackend {
  driver: "neon" | "pglite";
  db: unknown;
  store: Store;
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
  return { driver: "neon", db, store: createDrizzleStore(db as never) };
}

export async function createPgliteBackend(): Promise<DatabaseBackend> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite();
  await apply((statement) => client.exec(statement));
  const db = drizzle(client);
  return { driver: "pglite", db, store: createDrizzleStore(db as never) };
}
