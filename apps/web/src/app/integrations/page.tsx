import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  integrationSummary,
  integrations,
  statusFilters,
} from "@/lib/integrations";
import { cn } from "cn";

export default function IntegrationsPage() {
  return (
    <AppShell title="Integrations" active="/integrations">
      <div className="flex w-[1040px] flex-col gap-6">
        <div className="flex h-10 items-center justify-between">
          <p className="text-sm leading-5 text-muted-foreground">
            {integrationSummary}
          </p>
          <Link href="/new" className={cn(buttonVariants())}>
            New integration
          </Link>
        </div>

        <div className="flex h-8 items-center gap-2" aria-label="Filter integrations">
          {statusFilters.map((filter) => {
            const selected = filter === "All (4)";
            return (
              <button
                key={filter}
                type="button"
                aria-pressed={selected}
                className={cn(
                  "h-8 rounded-lg px-3 text-sm leading-5 font-medium",
                  selected
                    ? "bg-tint text-primary"
                    : "border border-border bg-white text-foreground",
                )}
              >
                {filter}
              </button>
            );
          })}
        </div>

        <Card className="gap-0 overflow-hidden rounded-[12px] border border-border py-0 shadow-[0_1px_2px_#14142B14] ring-0">
          <Table>
            <colgroup>
              <col className="w-[280px]" />
              <col className="w-[180px]" />
              <col className="w-[200px]" />
              <col className="w-[220px]" />
              <col className="w-[160px]" />
            </colgroup>
            <TableHeader>
              <TableRow className="border-border bg-background hover:bg-background">
                <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">
                  App
                </TableHead>
                <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">
                  Status
                </TableHead>
                <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">
                  Last sync
                </TableHead>
                <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">
                  Owner
                </TableHead>
                <TableHead className="h-10 px-4 text-right">
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {integrations.map((integration) => (
                <TableRow key={integration.app} className="border-border hover:bg-tint">
                  <TableCell className="h-14 px-4 text-sm text-foreground">
                    {integration.app}
                  </TableCell>
                  <TableCell className="h-14 px-4">
                    <StatusBadge status={integration.status} />
                  </TableCell>
                  <TableCell className="h-14 px-4 text-sm text-foreground">
                    {integration.lastSync}
                  </TableCell>
                  <TableCell className="h-14 px-4 text-sm text-foreground">
                    {integration.owner}
                  </TableCell>
                  <TableCell className="h-14 px-4 text-right">
                    <span className="text-sm leading-5 font-semibold text-primary">
                      Open
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </div>
    </AppShell>
  );
}
