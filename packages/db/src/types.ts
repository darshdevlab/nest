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
  | "NEEDS_TOKEN"
  | "NEEDS_KEY"
  | "NEEDS_GITHUB"
  | "HALTED";

export type Scenario = "happy" | "fix-loop" | "qa-reject" | "human-reject" | "demo-happy" | "demo-gate" | "product";

export type IntegrationStatus =
  | "Live"
  | "Starting"
  | "Building"
  | "Waiting approval"
  | "Needs token"
  | "Waiting for GitHub"
  | "Failing"
  | "Halted";

export interface Integration {
  id: string;
  userId: string;
  app: string;
  name: string;
  docsUrl: string;
  status: IntegrationStatus;
  owner: string;
  lastSync: string | null;
  host: string;
  activeVersionId: string | null;
  sample?: boolean;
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
  userId: string;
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
  simulated: boolean;
  steps: RunStep[];
  product: RunProduct | null;
  createdAt?: string;
  delivery?: RunDelivery | null;
  budgetHold?: BudgetHold | null;
  agentSpend?: Record<string, number>;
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
  userId: string;
  runId: string | null;
  agent: string;
  model: string | null;
  tool: string | null;
  args: unknown;
  decision: string;
  prevHash: string;
  hash: string;
  costUsd: number;
  createdAt?: string;
}

export interface Alert {
  id: string;
  userId: string;
  integrationId: string | null;
  message: string;
  level: "info" | "warning" | "error";
  kind: string;
  read: boolean;
  createdAt: string;
}

export interface ProductSource {
  kind: "url" | "text" | "file";
  label: string;
  text: string;
}

export interface ProductRow {
  id: string;
  user: string;
  licence: string;
  role: string;
  lastActive: string;
  logins: number;
  events: number;
}

export interface RunDelivery {
  prUrl: string;
  number: number;
  headSha: string;
  mergeSha: string | null;
  ci: "pending" | "pass" | "fail";
}

export interface BudgetHold {
  agent: string;
  plannedUsd: number;
  actualUsd: number;
  extraUsd: number;
  reason: string;
  resumeState: RunState;
}

export interface SpendLine {
  id: string;
  userId: string;
  integrationId: string;
  runId: string;
  agent: string;
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  simulated: boolean;
  createdAt: string;
}

export interface AgentMemory {
  id: string;
  userId: string;
  agent: string;
  integrationId: string | null;
  runId: string | null;
  body: string;
  createdAt: string;
}

export interface AgentLesson {
  id: string;
  userId: string;
  agent: string;
  integrationId: string | null;
  runId: string | null;
  problem: string;
  fix: string;
  rule: string;
  createdAt: string;
}

export interface AgentDecision {
  id: string;
  userId: string;
  agent: string;
  integrationId: string | null;
  runId: string | null;
  decision: string;
  reason: string;
  createdAt: string;
}

export interface RunProduct {
  approval: "auto" | "ask";
  gate: "brief" | "credential" | "plan" | "build" | "github" | "merge" | "promote" | "done";
  source: ProductSource;
  trd: string;
  planSteps: Array<{ agent: string; title: string; detail: string }>;
  endpoints: Array<{ method: string; path: string }>;
  auth: string;
  pagination: string;
  fields: string[];
  risk: string;
  hld: string;
  lld: string;
  docApproval: { trd: string; hld: string; lld: string } | null;
  commits: Array<{ id: string; url: string | null; agent: string; reason: string; at: string }>;
  pr: {
    title: string;
    number: number;
    branch: string;
    status: "open" | "merged";
    checks: Array<{ name: string; status: "pass" | "fail" | "pending" }>;
    files: Array<{ name: string; patch: string }>;
    url?: string | null;
    mergeSha?: string | null;
    ciUrl?: string | null;
  };
  monitor: {
    lastSync: string | null;
    successRate: number;
    latencyP95: number;
    recordsSynced: number;
    errorRate: number;
    nextSync: string;
    history: Array<{ at: string; status: "ok" | "failed"; latencyMs: number; records: number }>;
    series: number[];
  };
  rows: ProductRow[];
  samples: Array<{ name: string; body: string }>;
  sandboxLogs: string[];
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

export interface SecretHint {
  host: string;
  hint: string;
}

export interface Membership {
  organization: string;
  role: string;
}

export interface RunMessage {
  id: string;
  runId: string;
  userId: string;
  role: "user" | "agent";
  agent: string | null;
  body: string;
  kind: string;
  simulated: boolean;
  createdAt: string;
}

/** Column sized run view. The payload jsonb stays in the database. */
export interface RunSummary {
  id: string;
  integrationId: string;
  state: RunState;
  scenario: Scenario;
  mode: "auto" | "manual";
  simulated: boolean;
  costUsd: number;
  hasProduct: boolean;
  prUrl: string | null;
  gate: string | null;
  lastAgent: string | null;
  createdAt: string | null;
  monitor: RunProduct["monitor"] | null;
  sandboxOk: boolean;
  specApp: string | null;
}

export interface AccountFlags {
  sampleVersion: number;
  tourCompleted: boolean;
  simulation: boolean;
}

export interface Store {
  listIntegrations(userId: string): Promise<Integration[]>;
  getIntegration(userId: string, id: string): Promise<Integration | null>;
  saveIntegration(row: Integration): Promise<void>;
  deleteIntegration(userId: string, id: string): Promise<boolean>;
  listRuns(userId: string, integrationId?: string): Promise<Run[]>;
  listRunSummaries(userId: string): Promise<RunSummary[]>;
  getRun(userId: string, id: string): Promise<Run | null>;
  loadRun(id: string): Promise<Run | null>;
  saveRun(run: Run): Promise<void>;
  listVersions(userId: string, integrationId: string): Promise<Version[]>;
  saveVersion(version: Version): Promise<void>;
  activateVersion(userId: string, integrationId: string, versionId: string): Promise<void>;
  appendAudit(event: Omit<AuditEvent, "id" | "prevHash" | "hash">): Promise<AuditEvent>;
  listAudit(userId: string, runId?: string, since?: string): Promise<AuditEvent[]>;
  halt(userId: string): Promise<boolean>;
  setHalt(userId: string, halt: boolean): Promise<void>;
  reviewPolicy(userId: string): Promise<"auto" | "always">;
  setReviewPolicy(userId: string, review: "auto" | "always"): Promise<void>;
  tourCompleted(userId: string): Promise<boolean>;
  setTourCompleted(userId: string, completed: boolean): Promise<void>;
  simulationEnabled(userId: string): Promise<boolean>;
  setSimulation(userId: string, enabled: boolean): Promise<void>;
  sampleHidden(userId: string): Promise<boolean>;
  setSampleHidden(userId: string, hidden: boolean): Promise<void>;
  readFlags(userId: string): Promise<AccountFlags>;
  sampleVersion(userId: string): Promise<number>;
  setSampleVersion(userId: string, version: number): Promise<void>;
  listAlerts(userId: string, since?: string): Promise<Alert[]>;
  addAlert(alert: Alert): Promise<void>;
  markAlertRead(userId: string, id: string): Promise<void>;
  markAlertsRead(userId: string): Promise<void>;
  addApproval(approval: Approval): Promise<void>;
  listApprovals(runId: string): Promise<Approval[]>;
  replaceRecords(
    userId: string,
    integrationId: string,
    schema: "staging" | "data",
    rows: DataRecord[],
  ): Promise<void>;
  listRecords(userId: string, integrationId: string, schema: "staging" | "data"): Promise<DataRecord[]>;
  listSecrets(userId: string): Promise<SecretHint[]>;
  saveSecret(userId: string, host: string, ciphertext: string, hint: string): Promise<void>;
  readSecret(userId: string, host: string): Promise<string | null>;
  deleteSecret(userId: string, host: string): Promise<void>;
  clearIntegrationAlerts(userId: string, integrationId: string): Promise<void>;
  deleteAlert(userId: string, alertId: string): Promise<void>;
  membership(userId: string): Promise<Membership | null>;
  listMessages(userId: string, runId: string, since?: string): Promise<RunMessage[]>;
  latestMessageAt(userId: string, runId: string): Promise<string | null>;
  clearMessages(userId: string, runId: string): Promise<void>;
  updateMessageBody(userId: string, id: string, body: string): Promise<void>;
  updateAlertMessage(userId: string, id: string, message: string): Promise<void>;
  addMessage(message: Omit<RunMessage, "id" | "createdAt" | "kind"> & { kind?: string; createdAt?: string }): Promise<RunMessage>;
  listSpend(userId: string): Promise<SpendLine[]>;
  addSpend(line: Omit<SpendLine, "id" | "createdAt">): Promise<SpendLine>;
  listMemories(userId: string, agent?: string): Promise<AgentMemory[]>;
  addMemory(memory: Omit<AgentMemory, "id" | "createdAt">): Promise<AgentMemory>;
  listLessons(userId: string, agent?: string): Promise<AgentLesson[]>;
  addLesson(lesson: Omit<AgentLesson, "id" | "createdAt">): Promise<AgentLesson>;
  listDecisions(userId: string, agent?: string): Promise<AgentDecision[]>;
  addDecision(decision: Omit<AgentDecision, "id" | "createdAt">): Promise<AgentDecision>;
  providerKeyHint(userId: string): Promise<string | null>;
  saveProviderKey(userId: string, ciphertext: string, hint: string): Promise<void>;
  readProviderKey(userId: string): Promise<string | null>;
  deleteProviderKey(userId: string): Promise<void>;
}
