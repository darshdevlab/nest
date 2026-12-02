import { AppShell } from "@/components/app-shell";
import { ArmyView } from "@/components/simple-views";

export default function ArmyPage() {
  return (
    <AppShell title="Agent Army" active="/army">
      <ArmyView />
    </AppShell>
  );
}
