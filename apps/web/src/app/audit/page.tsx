import { AppShell } from "@/components/app-shell";
import { AuditView } from "@/components/audit-view";

export default function AuditPage() {
  return (
    <AppShell title="Audit & spend" active="/audit">
      <AuditView />
    </AppShell>
  );
}
