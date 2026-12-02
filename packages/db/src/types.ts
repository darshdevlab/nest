export type RunState =
  | "INTAKE"
  | "SPEC"
  | "DESIGN"
  | "G1"
  | "BUILD"
  | "TEST"
  | "REVIEW"
  | "G2"
  | "MERGE"
  | "ACTIVATE"
  | "MONITOR"
  | "NEEDS_HUMAN"
  | "HALTED";

export type Scenario = "happy" | "fix-loop" | "qa-reject" | "human-reject";

export interface User {
  id: string;
  email: string;
  name: string;
  password: string;
}

export interface Session {
  id: string;
  userId: string;
  email: string;
  name: string;
}

export interface Integration {
  id: string;
  app: string;
  docsUrl: string;
  status: "Live" | "Building" | "Waiting approval" | "Failing" | "Halted";
  owner: string;
  lastSync: string;
  host: string;
  activeVersionId: string | null;
}

export interface RunStep {
  id: string;
  agent: string;
  state: RunState;
  message: string;
  model: string | null;
}

export interface Run {
  id: string;
  integrationId: string;
  state: RunState;
  scenario: Scenario;
  mode: "auto" | "manual";
  spec: unknown;
  design: unknown;
  plan: unknown;
  sandbox: unknown;
  records: unknown[];
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  testLoops: number;
  qaLoops: number;
  toolCalls: number;
  g1: "approve" | "reject" | null;
  g2: "approve" | "reject" | null;
  error: string | null;
  steps: RunStep[];
}

export interface Version {
  id: string;
  integrationId: string;
  tag: string;
  active: boolean;
  plan: unknown;
}

export interface AuditEvent {
  id: string;
  runId: string | null;
  agent: string;
  model: string | null;
  tool: string | null;
  args: unknown;
  decision: string;
  prevHash: string;
  hash: string;
  costUsd: number;
}

export interface Alert {
  id: string;
  integrationId: string | null;
  message: string;
  level: "info" | "warning" | "error";
}

export interface Approval {
  id: string;
  runId: string;
  gate: "G1" | "G2";
  decision: "approve" | "reject";
  actor: string;
}

export interface DataRecord {
  id: string;
  integrationId: string;
  schema: "staging" | "data";
  app: string;
  user: string;
  licence: string;
  lastActive: string;
  usage: number;
}

export interface Store {
  findUser(email: string): Promise<User | null>;
  createSession(user: User): Promise<Session>;
  readSession(id: string): Promise<Session | null>;
  deleteSession(id: string): Promise<void>;
  listIntegrations(): Promise<Integration[]>;
  getIntegration(id: string): Promise<Integration | null>;
  saveIntegration(row: Integration): Promise<void>;
  listRuns(integrationId?: string): Promise<Run[]>;
  getRun(id: string): Promise<Run | null>;
  saveRun(run: Run): Promise<void>;
  listVersions(integrationId: string): Promise<Version[]>;
  saveVersion(version: Version): Promise<void>;
  activateVersion(integrationId: string, versionId: string): Promise<void>;
  appendAudit(event: Omit<AuditEvent, "id" | "prevHash" | "hash">): Promise<AuditEvent>;
  listAudit(runId?: string): Promise<AuditEvent[]>;
  halt(): Promise<boolean>;
  setHalt(halt: boolean): Promise<void>;
  listAlerts(): Promise<Alert[]>;
  addAlert(alert: Alert): Promise<void>;
  addApproval(approval: Approval): Promise<void>;
  listApprovals(runId: string): Promise<Approval[]>;
  replaceRecords(integrationId: string, schema: "staging" | "data", rows: DataRecord[]): Promise<void>;
  listRecords(integrationId: string, schema: "staging" | "data"): Promise<DataRecord[]>;
}
