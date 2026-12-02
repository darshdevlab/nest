import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { IntegrationDetail } from "@/components/integration-detail";

export default function IntegrationPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell title="Integration" active="/integrations">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading</p>}>
        <Resolved id={params} />
      </Suspense>
    </AppShell>
  );
}

async function Resolved({ id }: { id: Promise<{ id: string }> }) {
  const { id: integrationId } = await id;
  return <IntegrationDetail id={integrationId} />;
}
