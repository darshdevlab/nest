import { createPgliteBackend, createPostgresBackend, type DatabaseBackend, type Store } from "@nest/db";
import { ensureSeedAdmin } from "./seed";

let backend: Promise<DatabaseBackend> | null = null;

export function resetBackend(): void {
  backend = null;
}

export async function getBackend(): Promise<DatabaseBackend> {
  if (!backend) {
    const url = process.env.DATABASE_URL;
    const created = url
      ? createPostgresBackend(url)
      : process.env.NEST_DB === "pglite"
        ? createPgliteBackend()
        : Promise.reject(new Error("Database is not configured."));
    backend = created.then(async (value) => {
      await ensureSeedAdmin(value.db);
      return value;
    });
    backend = backend.catch((error: unknown) => {
      backend = null;
      throw error;
    });
  }
  return backend;
}

export async function getStore(): Promise<Store> {
  return (await getBackend()).store;
}
