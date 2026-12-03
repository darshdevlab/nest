import { AppShell } from "@/components/app-shell";
import { MonitoringView } from "@/components/monitoring-view";

export default function MonitoringPage() {
  return (
    <AppShell title="Monitoring" active="/monitoring">
      <MonitoringView />
    </AppShell>
  );
}
