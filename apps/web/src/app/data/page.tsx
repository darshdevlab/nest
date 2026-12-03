import { AppShell } from "@/components/app-shell";
import { DataView } from "@/components/data-view";

export default function DataPage() {
  return (
    <AppShell title="Data" active="/data">
      <DataView />
    </AppShell>
  );
}
