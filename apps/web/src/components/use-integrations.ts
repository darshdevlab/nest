"use client";

import { useEffect, useState } from "react";
import { useSimulation } from "@/components/simulation-context";
import { api } from "@/lib/api";
import type { IntegrationStatus } from "@/lib/integrations";

export interface IntegrationListItem {
  id: string;
  app: string;
  name?: string;
  host: string;
  status: IntegrationStatus;
  lastSync: string | null;
  owner: string;
  sample?: boolean;
}

export function useIntegrationList(refresh = 0) {
  const [rows, setRows] = useState<IntegrationListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { simulation } = useSimulation();
  useEffect(() => {
    let live = true;
    setRows(null);
    api<IntegrationListItem[]>("/api/integrations")
      .then((next) => {
        if (live) setRows(next);
      })
      .catch((reason: Error) => {
        if (live) setError(reason.message);
      });
    return () => {
      live = false;
    };
  }, [simulation, refresh]);

  return { rows, error };
}
