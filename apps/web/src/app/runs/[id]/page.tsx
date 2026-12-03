import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { RunView } from "@/components/run-view";

export default function RunPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="px-4 py-8 text-sm text-muted-foreground">Agents are working.</p>}>
      <Resolved id={params} />
    </Suspense>
  );
}

async function Resolved({ id }: { id: Promise<{ id: string }> }) {
  const { id: runId } = await id;
  return (
    <AppShell title="Run" active="/integrations">
      <RunView id={runId} />
    </AppShell>
  );
}
