import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { IntegrationWorkspace } from "@/components/integration-workspace";

export default function IntegrationPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="px-4 py-8 text-sm text-muted-foreground">Loading the integration.</p>}>
      <Resolved id={params} />
    </Suspense>
  );
}

async function Resolved({ id }: { id: Promise<{ id: string }> }) {
  const { id: integrationId } = await id;
  return (
    <AppShell title="Integration" active="/integrations" bleed>
      <IntegrationWorkspace id={integrationId} />
    </AppShell>
  );
}
