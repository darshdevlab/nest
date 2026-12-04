import { Badge } from "@/components/ui/badge";
import type { IntegrationStatus } from "@/lib/integrations";

const variantByStatus = {
  Live: "live",
  Starting: "building",
  Building: "building",
  "Waiting approval": "waiting",
  "Needs token": "waiting",
  "Waiting for GitHub": "waiting",
  Failing: "failing",
  Halted: "failing",
} as const;

export function StatusBadge({ status }: { status: IntegrationStatus }) {
  return <Badge variant={variantByStatus[status]}>{status}</Badge>;
}
