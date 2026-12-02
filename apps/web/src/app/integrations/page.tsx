import { AppShell } from "@/components/app-shell";
import { IntegrationsView } from "@/components/integrations-view";

export default function IntegrationsPage() {
  return (
    <AppShell title="Integrations" active="/integrations">
      <IntegrationsView />
    </AppShell>
  );
}
