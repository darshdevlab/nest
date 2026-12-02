import { SCHEMA_SQL } from "./sql";
import { createDrizzleStore } from "./drizzle-store";
import type { Store } from "./types";

export async function createPostgresStore(databaseUrl: string): Promise<Store> {
  const { neon } = await import("@neondatabase/serverless");
  const { drizzle } = await import("drizzle-orm/neon-http");
  const sql = neon(databaseUrl);
  const statements = SCHEMA_SQL.split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
  for (const statement of statements) {
    await sql.query(statement);
  }
  const db = drizzle(sql);
  return createDrizzleStore(db as never);
}
