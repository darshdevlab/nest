import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { RunView } from "@/components/run-view";

export default function RunPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell title="Run" active="/new">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Agents are working.</p>}>
        <Resolved id={params} />
      </Suspense>
    </AppShell>
  );
}

async function Resolved({ id }: { id: Promise<{ id: string }> }) {
  const { id: runId } = await id;
  return <RunView id={runId} />;
}
