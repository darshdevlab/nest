import { createPgliteBackend, createPostgresBackend, type DatabaseBackend, type Store } from "@nest/db";

let backend: Promise<DatabaseBackend> | null = null;

export function resetBackend(): void {
  backend = null;
}

export async function getBackend(): Promise<DatabaseBackend> {
  if (!backend) {
    const url = process.env.DATABASE_URL;
    if (url) {
      backend = createPostgresBackend(url);
    } else if (process.env.NEST_DB === "pglite") {
      backend = createPgliteBackend();
    } else {
      backend = Promise.reject(new Error("Database is not configured."));
    }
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
