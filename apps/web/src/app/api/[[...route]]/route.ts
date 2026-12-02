import { app } from "@nest/api";
import { connection } from "next/server";

async function handle(request: Request) {
  await connection();
  return app.fetch(request);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
