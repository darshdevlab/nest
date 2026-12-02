"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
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
import { api } from "@/lib/api";
import type { IntegrationStatus } from "@/lib/integrations";
import { cn } from "cn";

interface IntegrationRow {
  id: string;
  app: string;
  status: IntegrationStatus;
  lastSync: string;
  owner: string;
}

const filters = ["All", "Live", "Building", "Waiting approval", "Failing"] as const;

export function IntegrationsView() {
  const [rows, setRows] = useState<IntegrationRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");

  useEffect(() => {
    api<{ integrations: IntegrationRow[] }>("/api/integrations")
      .then((body) => setRows(body.integrations))
      .catch((reason: Error) => setError(reason.message));
  }, []);

  const visible = (rows ?? []).filter((row) => filter === "All" || row.status === filter);

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm leading-5 text-muted-foreground">
          {rows ? `${rows.length} apps · Acme Corp` : "Loading integrations"}
        </p>
        <Link href="/new" className={cn(buttonVariants())}>
          New integration
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label="Filter integrations">
        {filters.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={filter === item}
            onClick={() => setFilter(item)}
            className={cn(
              "h-8 rounded-lg px-3 text-sm leading-5 font-medium",
              filter === item
                ? "bg-tint text-primary"
                : "border border-border bg-white text-foreground",
            )}
          >
            {item === "All" ? `All (${rows?.length ?? 0})` : item}
          </button>
        ))}
      </div>

      {error ? <p className="text-sm text-error-text">{error}</p> : null}

      <Card className="gap-0 overflow-hidden rounded-[12px] border border-border py-0 shadow-[0_1px_2px_#14142B14] ring-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-border bg-background hover:bg-background">
                <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">App</TableHead>
                <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">Status</TableHead>
                <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">Last sync</TableHead>
                <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">Owner</TableHead>
                <TableHead className="h-10 px-4 text-right">
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((integration) => (
                <TableRow key={integration.id} className="border-border hover:bg-tint">
                  <TableCell className="h-14 px-4 text-sm text-foreground">{integration.app}</TableCell>
                  <TableCell className="h-14 px-4">
                    <StatusBadge status={integration.status} />
                  </TableCell>
                  <TableCell className="h-14 px-4 text-sm text-foreground">{integration.lastSync}</TableCell>
                  <TableCell className="h-14 px-4 text-sm text-foreground">{integration.owner}</TableCell>
                  <TableCell className="h-14 px-4 text-right">
                    <Link
                      href={`/integrations/${integration.id}`}
                      className="text-sm leading-5 font-semibold text-primary"
                    >
                      Open
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
