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
  const [loadedKey, setLoadedKey] = useState("");
  const { revision } = useSimulation();
  const key = `${revision}:${refresh}`;

  useEffect(() => {
    let live = true;
    api<IntegrationListItem[]>("/api/integrations")
      .then((next) => {
        if (!live) return;
        setRows(next);
        setLoadedKey(key);
      })
      .catch((reason: Error) => {
        if (!live) return;
        setError(reason.message);
        setLoadedKey(key);
      });
    return () => {
      live = false;
    };
  }, [key]);

  return { rows: loadedKey === key ? rows : null, error };
}
