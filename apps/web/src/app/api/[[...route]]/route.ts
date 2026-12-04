import { createApp } from "@nest/api";
import { connection } from "next/server";
import { start } from "workflow/api";
import { gateHook, integrationWorkflow, tokenHook } from "@/workflows/integration";

export const maxDuration = 300;

const app = createApp({
  async onRunStarted(runId) {
    await start(integrationWorkflow, [runId]);
  },
  async resumeGate(token, payload) {
    await gateHook.resume(token, payload);
  },
  async resumeToken(token, payload) {
    await tokenHook.resume(token, payload);
  },
});

async function handle(request: Request) {
  await connection();
  return app.fetch(request);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
