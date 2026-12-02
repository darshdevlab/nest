export type IntegrationStatus =
  | "Live"
  | "Building"
  | "Waiting approval"
  | "Failing"
  | "Halted";

export interface Integration {
  app: string;
  status: IntegrationStatus;
  lastSync: string;
  owner: string;
}

export const integrations: readonly Integration[] = [
  {
    app: "Calendly",
    status: "Live",
    lastSync: "2 min ago",
    owner: "Darsh Dave",
  },
  {
    app: "Slack",
    status: "Building",
    lastSync: "—",
    owner: "Darsh Dave",
  },
  {
    app: "Salesforce",
    status: "Waiting approval",
    lastSync: "—",
    owner: "Darsh Dave",
  },
  {
    app: "Zoom",
    status: "Failing",
    lastSync: "1 hour ago",
    owner: "Darsh Dave",
  },
];

export const integrationSummary = "4 apps · 1 live · 1 failing";

export const statusFilters = [
  "All (4)",
  "Live",
  "Building",
  "Waiting approval",
  "Failing",
] as const;
