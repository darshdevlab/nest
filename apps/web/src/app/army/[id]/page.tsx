import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { AgentProfile } from "@/components/agent-profile";

export default function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="px-4 py-8 text-sm text-muted-foreground">Loading the agent.</p>}>
      <Resolved id={params} />
    </Suspense>
  );
}

async function Resolved({ id }: { id: Promise<{ id: string }> }) {
  const { id: agentId } = await id;
  return (
    <AppShell title="Agent" active="/army">
      <AgentProfile id={agentId} />
    </AppShell>
  );
}
