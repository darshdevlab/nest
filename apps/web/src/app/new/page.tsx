import { AppShell } from "@/components/app-shell";
import { NewIntegrationForm } from "@/components/new-integration-form";

export default function NewIntegrationPage() {
  return (
    <AppShell title="New integration" active="/integrations">
      <NewIntegrationForm />
    </AppShell>
  );
}
