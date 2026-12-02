import { AppShell } from "@/components/app-shell";
import { InfraView } from "@/components/simple-views";

export default function InfraPage() {
  return (
    <AppShell title="Existing infra" active="/infra">
      <InfraView />
    </AppShell>
  );
}
