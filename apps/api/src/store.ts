import { getMemoryStore, type Store } from "@nest/db";

let postgres: Promise<Store> | null = null;

export async function getStore(): Promise<Store> {
  const url = process.env.DATABASE_URL;
  if (!url) return getMemoryStore();
  if (!postgres) {
    postgres = import("@nest/db/postgres").then((mod) => mod.createPostgresStore(url));
  }
  return postgres;
}
