import { AppShell } from "@/components/app-shell";
import { AlertsView } from "@/components/simple-views";

export default function AlertsPage() {
  return (
    <AppShell title="Alerts" active="/alerts">
      <AlertsView />
    </AppShell>
  );
}
