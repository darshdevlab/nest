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
      const tail = (process.env.SEED_ADMIN_PASSWORD ?? "").slice(-4);
      if (tail.length === 4) {
        await value.query("delete from ctl.api_tokens where right(hint, 4) = $1", [tail]).catch(() => undefined);
      }
      await value
        .query(
          "delete from ctl.api_tokens where host = 'api.calendly.com' or host like 'api.calendly.com#%' or host = 'api.demo.nest' or host like 'api.demo.nest#%'",
        )
        .catch(() => undefined);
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
