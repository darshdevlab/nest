"use client";

import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { RichEmpty } from "@/components/rich-empty";
import { SelectField } from "@/components/select-field";
import { useSimulation } from "@/components/simulation-context";
import { api } from "@/lib/api";
import { lastActiveLabel } from "@/lib/last-active";

interface RecordRow {
  id: string;
  user: string;
  licence: string;
  lastActive: string;
  usage: number;
}

interface IntegrationOption {
  id: string;
  app: string;
  name?: string;
}

export function DataView() {
  const [integrations, setIntegrations] = useState<IntegrationOption[]>([]);
  const [selected, setSelected] = useState("");
  const [records, setRecords] = useState<RecordRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const { simulation, revision } = useSimulation();

  useEffect(() => {
    let stop = false;
    setRecords(null);
    api<{ integrations: IntegrationOption[]; selected: string; records: RecordRow[] }>(
      `/api/data${selected ? `?integration=${selected}` : ""}`,
    )
      .then((body) => {
        if (stop) return;
        setIntegrations(body.integrations);
        setSelected(body.selected);
        setRecords(body.records);
      })
      .catch((reason: Error) => {
        if (!stop) setError(reason.message);
      });
    return () => {
      stop = true;
    };
  }, [selected, revision]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (records ?? []).filter((row) => !needle || row.user.toLowerCase().includes(needle) || row.licence.toLowerCase().includes(needle));
  }, [records, query]);
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice(page * pageSize, page * pageSize + pageSize);
  const active = filtered.filter((row) => row.usage >= 10).length;
  const chart = [
    { name: "Active", value: active },
    { name: "Inactive", value: Math.max(0, filtered.length - active) },
  ];

  return (
    <div className="flex w-full flex-col gap-4" data-testid="data-page" data-tour="tour-data">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm font-medium" htmlFor="data-integration">
          Integration
        </label>
        <SelectField
          id="data-integration"
          value={selected}
          onChange={(event) => {
            setPage(0);
            setSelected(event.target.value);
          }}
        >
          {integrations.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name || item.app}
            </option>
          ))}
        </SelectField>
        <input
          className="h-10 w-full min-w-0 flex-1 basis-full rounded-lg border border-border bg-card px-3 text-sm sm:basis-auto"
          placeholder="Search users"
          value={query}
          onChange={(event) => {
            setPage(0);
            setQuery(event.target.value);
          }}
          aria-label="Search users"
        />
      </div>
      {error ? <p className="text-sm text-error-text">{error}</p> : null}
      {records === null && !error ? <div className="h-40 animate-pulse rounded-2xl bg-muted" /> : null}
      {records && records.length === 0 ? (
        <RichEmpty title="No synced rows" body="Rows appear here after a real sync. Nothing is invented while the integration is still waiting." preview={["Users", "Memberships", "Usage"]} />
      ) : null}
      {records && records.length > 0 ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="overflow-x-auto rounded-2xl border border-border bg-card" data-testid="data-table">
            <table className="w-full text-left text-sm">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Licence</th>
                  <th className="hidden px-4 py-3 font-medium sm:table-cell">Last active</th>
                  <th className="px-4 py-3 font-medium">Usage</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="px-4 py-3 break-all sm:break-normal">
                      {row.user}
                      <span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">Last active {lastActiveLabel(row.lastActive)}</span>
                    </td>
                    <td className="px-4 py-3">{row.licence}</td>
                    <td className="hidden px-4 py-3 sm:table-cell">{lastActiveLabel(row.lastActive)}</td>
                    <td className="px-4 py-3">{row.usage}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between gap-3 px-6 py-4 text-sm">
              <button type="button" disabled={page === 0} className="rounded-lg px-3 py-2 font-semibold text-primary disabled:cursor-not-allowed disabled:text-muted-foreground" onClick={() => setPage((value) => Math.max(0, value - 1))}>
                Previous
              </button>
              <span>
                {page + 1} / {pageCount}
              </span>
              <button type="button" disabled={page >= pageCount - 1} className="rounded-lg px-3 py-2 font-semibold text-primary disabled:cursor-not-allowed disabled:text-muted-foreground" onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}>
                Next
              </button>
            </div>
          </div>
          <div className="h-64 rounded-2xl border border-border bg-card p-4" data-testid="data-chart">
            <p className="mb-2 text-sm font-semibold">Active and inactive</p>
            <ResponsiveContainer width="100%" height="85%">
              <BarChart data={chart}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="value" fill={simulation ? "#6d4cff" : "#2145ff"} radius={6} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
