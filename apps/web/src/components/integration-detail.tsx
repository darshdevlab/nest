"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import type { IntegrationStatus } from "@/lib/integrations";

interface Detail {
  integration: {
    id: string;
    app: string;
    status: IntegrationStatus;
    docsUrl: string;
    host: string;
    owner: string;
    lastSync: string | null;
  };
  versions: Array<{ id: string; tag: string; active: boolean }>;
  records: Array<{ id: string; user: string; licence: string; usage: number; lastActive: string }>;
  runs: Array<{ id: string; state: string }>;
}

export function IntegrationDetail({ id }: { id: string }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<Detail>(`/api/integrations/${id}`)
      .then((body) => {
        if (!cancelled) setDetail(body);
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function rollback() {
    setError(null);
    try {
      await api(`/api/integrations/${id}/rollback`, { method: "POST", body: "{}" });
      setDetail(await api<Detail>(`/api/integrations/${id}`));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Rollback failed.");
    }
  }

  if (!detail) return <p className="text-sm text-muted-foreground">{error ?? "Loading."}</p>;

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-foreground">{detail.integration.app}</h2>
          <p className="text-sm text-muted-foreground">{detail.integration.host}</p>
        </div>
        <StatusBadge status={detail.integration.status} />
      </div>
      <p className="text-sm text-muted-foreground">
        {detail.integration.docsUrl} · {detail.integration.owner} ·{" "}
        {detail.integration.lastSync ? new Date(detail.integration.lastSync).toLocaleString() : "Not synced"}
      </p>
      {error ? <p className="text-sm text-error-text">{error}</p> : null}

      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">Versions</h3>
          <Button type="button" variant="outline" data-testid="rollback" onClick={() => void rollback()}>
            Roll back
          </Button>
        </div>
        {detail.versions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No versions yet. A version is created when you promote a run.</p>
        ) : (
          <ul className="text-sm">
            {detail.versions.map((version) => (
              <li key={version.id}>
                {version.tag} {version.active ? "· active" : ""}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">Connected app data</h3>
        {detail.records.length === 0 ? (
          <EmptyState title="No production rows" body="Approve a sandbox run to publish users, licences, and usage." />
        ) : (
          <ul className="text-sm">
            {detail.records.map((record) => (
              <li key={record.id} data-testid="prod-user">
                {record.user} · {record.licence} · usage {record.usage} · {record.lastActive}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">Runs</h3>
        {detail.runs.length === 0 ? <p className="text-sm text-muted-foreground">No runs.</p> : null}
        <ul className="flex flex-col gap-1 text-sm">
          {detail.runs.map((run) => (
            <li key={run.id}>
              <Link href={`/runs/${run.id}`} className="font-semibold text-primary">
                {run.state}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
