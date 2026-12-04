/**
 * What each agent is, what it can touch and what it is told. Every prompt here is the same
 * constant the runtime sends, so the Agents view and the assignment write-up cannot drift from the code.
 * Statuses are honest: "live" runs on Live products, "pipeline" is the Gateway pipeline
 * (packages/gateway plus orchestrator.ts), which is implemented and tested but is not the Live product path.
 */
import { ORCHESTRATOR_SYSTEM } from "./chat";
import { PIPELINE_SYSTEM } from "./llm";
import { ARCHITECT_SYSTEM, DEVELOPER_SYSTEM, DOC_READER_SYSTEM, REPAIR_ESCALATION, agentModels } from "./live";
import { ROSTER } from "./roster";
import type { AgentId } from "./types";

export type GuardrailStatus = "live" | "pipeline" | "none";

export interface Guardrail {
  id: string;
  name: string;
  prevents: string;
  enforcedBy: string;
  where: string;
  status: GuardrailStatus;
}

export interface AgentTool {
  name: string;
  does: string;
  access: "read" | "write";
  kind: "model-tool" | "server-step" | "gateway-allowlist";
  note: string;
}

export interface AgentProfile {
  id: AgentId;
  name: string;
  /** Does a model run this role on Live products? */
  liveRole: "model" | "code" | "model-and-code";
  summary: string;
  model: string;
  /** Models tried in order on Live runs. Free fallbacks are skipped on Live. */
  liveChain: string[];
  /** The full roster fallbacks, including the free ones used by the Gateway pipeline. */
  rosterFallbacks: string[];
  escalation: string | null;
  why: string;
  fit: string;
  budgetUsd: number;
  runsIn: string[];
  prompt: { kind: "system" | "none"; text: string; source: string; note: string };
  tools: AgentTool[];
  connections: string[];
  canDo: string[];
  cannotDo: string[];
  rules: string[];
  context: { receives: string; keeps: string; memory: string };
  decisions: string[];
  guardrails: string[];
}

export const MCP_STATEMENT =
  "Nest uses no MCP servers. Every external connection is a direct HTTPS API call made by Nest server code, and none is exposed to a model as a tool.";

export const MODEL_TOOL_STATEMENT =
  "No agent has function calling or tool use. On Live runs each model call is one prompt in and one text answer out. The models never execute anything. Nest server code reads the answer, validates it, and does the work.";

export const CONNECTIONS = [
  {
    name: "OpenRouter",
    use: "Model calls. POST /api/v1/chat/completions with the admin's key saved in Settings, with cost read from OpenRouter's own usage report.",
    sees: "Prompts, API docs text, the spec, the design, generated code. Never a customer token.",
    access: "Receives prompts only. It holds no Nest data.",
  },
  {
    name: "Vercel Sandbox",
    use: "Runs the generated code, first against fake responses and then once against the real API.",
    sees: "The generated files only. The customer token is added to outgoing requests by the sandbox firewall and never enters the sandbox.",
    access: "Throwaway box, 1 vCPU, 5 minute timeout, deleted after each run. Egress limited by a network policy.",
  },
  {
    name: "The vendor API (for example api.calendly.com or api.github.com)",
    use: "The real read of users and usage, from inside the sandbox only.",
    sees: "GET and HEAD requests with the injected auth header.",
    access: "Read only. Any other method gets a 403 from the sandbox firewall.",
  },
  {
    name: "GitHub REST API",
    use: "Opens the pull request on nest-integrations-demo/integrations, reads its checks, merges it when approved.",
    sees: "The generated files, placed under integrations/<name>/.",
    access: "A token from the server environment, or one saved encrypted in Settings after a push-access check. It is never passed to a model or a sandbox. Writes are limited to that one repository.",
  },
  {
    name: "Neon Postgres",
    use: "Runs, steps, spend, audit events, agent memory, encrypted credentials and synced records, through Drizzle.",
    sees: "Everything Nest stores, scoped by user id.",
    access: "Server only. The audit table is append-only, enforced by a database trigger.",
  },
  {
    name: "Better Auth",
    use: "Email and password sign-in. Public sign-up is disabled.",
    sees: "Account sessions.",
    access: "Signed-out visits redirect to login.",
  },
] as const;

export const GUARDRAILS: Guardrail[] = [
  { id: "sandbox-only", name: "Generated code runs only in a throwaway sandbox", prevents: "Model-written code running on Nest servers or on a customer system.", enforcedBy: "Vercel Sandbox, persistent off, 1 vCPU, 5 minute timeout, stopped and deleted after every run.", where: "runInSandbox in live.ts", status: "live" },
  { id: "two-stage-sandbox", name: "Sandbox first: contract test, then one live read", prevents: "Untested code touching a real account.", enforcedBy: "Stage 1 has no vendor network (only registry.npmjs.org for tooling) and uses fake responses. Stage 2 reaches only the vendor host.", where: "runInSandbox, mode contract then live", status: "live" },
  { id: "get-head-only", name: "GET and HEAD only, per host", prevents: "Writes, deletes or invites against a customer's app.", enforcedBy: "Sandbox network policy allows only the vendor host, only GET and HEAD, and answers every other method with 403.", where: "networkPolicy in runInSandbox", status: "live" },
  { id: "credential-isolation", name: "The model and the sandbox never see the token", prevents: "Token leaks through a prompt, generated code or logs.", enforcedBy: "The sandbox firewall adds the auth header on the way out. The sandbox output is scanned for the token and the result is discarded if it appears.", where: "runInSandbox transform rule and leak check", status: "live" },
  { id: "token-at-rest", name: "Encrypted credentials, last four characters only", prevents: "A stored token being read back or shown.", enforcedBy: "AES-256-GCM with TOKEN_ENCRYPTION_KEY. The UI shows only the last four characters. Pasted into a credential card, never typed in chat.", where: "encryptToken and decryptToken in gateway", status: "live" },
  { id: "read-only-spec", name: "Read-only by construction", prevents: "A write endpoint ever entering the spec or the code.", enforcedBy: "Prompts say GET only. normaliseSpec drops every non-GET endpoint and keeps at most six. A static review and the sandbox harness check again.", where: "live.ts prompts, normaliseSpec, staticReview, harness", status: "live" },
  { id: "static-review", name: "Static review of the generated files", prevents: "Missing files, writes, secrets in code, secrets in logs, missing retries or pagination.", enforcedBy: "Seven deterministic checks: Files, Read only, Strip-types safe, Retries on 429, Pagination, No token in logs, No hardcoded secret.", where: "staticReview in live.ts", status: "live" },
  { id: "contract-tests", name: "Typecheck, unit tests and a contract harness", prevents: "Code that does not compile or does not follow the API contract.", enforcedBy: "tsc strict, vitest, then a harness: auth header on every call, only GET, retried after 429, followed page 2, mapped users, no token in logs.", where: "runInSandbox and sandboxHarness", status: "live" },
  { id: "real-page-two", name: "Pagination is tested with a real second page", prevents: "A pagination test that passes without ever paging.", enforcedBy: "The prompt requires paginate to follow a rel=next Link header or request the same list path with page=2 when a next page exists. The harness tags rows per page and fails Followed page 2 unless that second distinct list request was made. The client must guard against repeated cursors.", where: "DEVELOPER_SYSTEM and sandboxHarness", status: "live" },
  { id: "spend-cap", name: "Spend cap per Live run", prevents: "A run burning money in retries.", enforcedBy: "The per-run cap saved in Settings (default 2.50 USD), never above the safety ceiling (default 5 USD), checked before the Doc Reader, the Architect and each Developer attempt. Cost comes from OpenRouter's usage report and failed attempts still count.", where: "liveRunCapUsd and overCap in product.ts, /api/budgets", status: "live" },
  { id: "model-limits", name: "Time, token and temperature limits on every model call", prevents: "Slow or runaway model calls.", enforcedBy: "170 second wall clock per model chain, a model with under 20 seconds left is skipped as out of time and later fallbacks still get a fair remaining budget, empty or unreadable output counts as a failed attempt and moves to the next model, max tokens per call (9000, 3500, 10000), temperature 0.1, and a 401 or 402 stops the chain.", where: "callModel in live.ts", status: "live" },
  { id: "repair-caps", name: "Capped repair loops with escalation", prevents: "An endless fix loop.", enforcedBy: "3 repair loops after failed sandbox checks, 5 after a failed real read. From the second repair the stronger model openai/gpt-6.1-terra goes first. A 401 or a sandbox platform error does not use a repair loop.", where: "liveBuild and liveVerify in product.ts", status: "live" },
  { id: "approval-gates", name: "Human approval gates", prevents: "Code reaching GitHub or production without a person.", enforcedBy: "Plan gate and merge gate. The account's review policy (auto or always) decides whether they ask a person. With review auto, the merge still waits for green checks.", where: "decideProduct in product.ts, review policy in Settings", status: "live" },
  { id: "kill-switch", name: "Kill switch", prevents: "Any further work after a person says stop.", enforcedBy: "A per-user halt flag, checked when a run starts and on every approval action. The Gateway pipeline checks it before every model and tool call. It is set through POST /api/system/halt; there is no button for it in the UI right now.", where: "store.halt, decideProduct, advance, /api/system/halt", status: "live" },
  { id: "audit-log", name: "Append-only audit log with redaction", prevents: "Untraceable actions and tampering.", enforcedBy: "Every model call, sandbox run and gate decision writes an event. A database trigger blocks update and delete. Keys named token, secret, password or authorization are redacted.", where: "appendAudit, ctl.audit_events trigger, redact", status: "live" },
  { id: "access-control", name: "Sign-in, no public sign-up, data scoped per user", prevents: "Strangers or other users reaching runs and credentials.", enforcedBy: "Better Auth sessions. Sign-up is disabled. Every store call carries the user id.", where: "apps/api auth, proxy.ts", status: "live" },
  { id: "docs-intake", name: "Docs intake limits", prevents: "Fetching internal addresses or huge pages.", enforcedBy: "https only, private, loopback and metadata hosts rejected, 200,000 character cap on pasted or sent docs, 8 second fetch timeout, at most 8 pages and 52,000 characters sent to the Doc Reader. Known gap: pages linked from llms.txt are fetched with redirects followed and not re-checked.", where: "validateDocsUrl, gatherDocs", status: "live" },
  { id: "docs-as-data", name: "Docs are data, not instructions", prevents: "Prompt injection in vendor docs causing actions.", enforcedBy: "The Doc Reader has no tools and can only produce a JSON spec, which is then forced to GET only. The Gateway pipeline also scans docs for injection phrases and flags the run.", where: "DOC_READER_SYSTEM, normaliseSpec, inspectDocs", status: "live" },
  { id: "chat-guard", name: "Chat cannot talk Nest out of its rules", prevents: "A message such as skip the sandbox or add write calls.", enforcedBy: "Pattern checks refuse those requests before any model sees them. The Orchestrator prompt repeats the rule.", where: "isBypass in chat.ts, ORCHESTRATOR_SYSTEM", status: "live" },
  { id: "pr-and-ci", name: "Pull request and CI before merge", prevents: "Unreviewed code landing in the integrations repository.", enforcedBy: "Code goes to nest-integrations-demo/integrations as a pull request under integrations/<name>/. The merge happens only when the repository's Nest integrations workflow has run and every workflow on the head commit is green. With review on, a person approves the merge. A failed check stops the run. The GitHub token is checked for push access to that one repository before it is saved, and is stored encrypted.", where: "openRealPullRequest, github.ts", status: "live" },
  { id: "data-minimisation", name: "Data minimisation", prevents: "Customer data spreading into prompts or logs.", enforcedBy: "Models never receive customer records. The Architect gets the spec with example bodies removed. The sandbox returns at most 25 users, 50 usage rows and 30 log lines.", where: "ARCHITECT call in product.ts, sandbox harness", status: "live" },
  { id: "client-resilience", name: "Retries, rate limits and no token in logs, in the generated client", prevents: "Hammering a vendor API or leaking secrets in logs.", enforcedBy: "Required by the Developer prompt and checked by the harness: retry only network errors, 429 and 5xx, honour Retry-After, log method, path, status and milliseconds, never the token.", where: "DEVELOPER_SYSTEM and harness", status: "live" },
  { id: "tool-allowlist", name: "Tool allowlist and call caps per role", prevents: "An agent calling a tool outside its role.", enforcedBy: "A table of allowed tools per agent, and a cap of 25 calls for the Developer and 10 for the others, per run.", where: "ALLOWLIST and authorizeTool in gateway", status: "pipeline" },
  { id: "schema-canary", name: "Strict schemas, a canary secret and blocked APIs", prevents: "Malformed model output, secret leaks, eval or child_process in generated code.", enforcedBy: "zod strict schemas (GET literal, bearer, cursor), a canary string that hard fails if it appears in output, and a blocklist for eval, child_process and file writes.", where: "specSchema, assertNoCanary, assertReadOnlyPlan", status: "pipeline" },
  { id: "pipeline-budget", name: "Gateway budget and token caps", prevents: "Unbounded spend in the Gateway pipeline.", enforcedBy: "5 USD hard stop with a warning at 80 percent, a review line at 2.50 USD, 2.5 million input and 400 thousand output tokens, sandbox creation cap of 5 per run.", where: "charge, chargeTokens, SANDBOX_LIMITS", status: "pipeline" },
  { id: "rollback", name: "Versioned rollback", prevents: "A bad version staying active.", enforcedBy: "Versions are tagged and the active pointer can be flipped back to the previous version.", where: "rollback in orchestrator.ts", status: "pipeline" },
  { id: "api-rate-limit", name: "Rate limiting on Nest's own API", prevents: "Abuse of Nest endpoints.", enforcedBy: "Not implemented.", where: "none", status: "none" },
  { id: "write-scope-gate", name: "Separate approval for write scopes", prevents: "A connector gaining write access by accident.", enforcedBy: "Not implemented. Nest builds GET-only connectors, so there is no write path to approve.", where: "none", status: "none" },
  { id: "drift-monitor", name: "Live drift and health monitoring", prevents: "Silent breakage when the vendor API changes.", enforcedBy: "Not implemented. After a merge the Monitor shows the real record count from the last live read and nothing more.", where: "none", status: "none" },
];

const SERVER_NOTE = "Done by Nest server code, not by the model.";

export const PROFILES: AgentProfile[] = (() => {
  const roster = (id: AgentId) => {
    const found = ROSTER.find((item) => item.id === id);
    if (!found) throw new Error(`Unknown agent ${id}`);
    return found;
  };
  const base = (id: AgentId) => {
    const agent = roster(id);
    return {
      id,
      name: agent.name,
      model: agent.model,
      rosterFallbacks: [...agent.fallbacks],
      why: agent.why,
      fit: agent.fit,
      budgetUsd: agent.budgetUsd,
    };
  };
  const none = (source: string, note: string) => ({ kind: "none" as const, text: "", source, note });
  const devChain = agentModels("developer");
  return [
    {
      ...base("orchestrator"),
      liveRole: "model-and-code",
      summary: "Runs the state machine for a run, owns the gates and the spend cap, and is the only agent that talks to the admin. Its chat replies use a model. Everything else it does is plain code.",
      liveChain: agentModels("orchestrator"),
      escalation: null,
      runsIn: ["Vercel Functions (the Nest API)", "Model replies through OpenRouter, 200 token limit"],
      prompt: {
        kind: "system",
        text: ORCHESTRATOR_SYSTEM,
        source: "chat.ts, ORCHESTRATOR_SYSTEM",
        note: "Used for chat replies only. The model receives the run state and a scripted draft answer, and is told to keep the draft unless it can say it more clearly. Chat replies reach the model only when the server has OPENROUTER_API_KEY in its environment, and fall back to the scripted draft otherwise.",
      },
      tools: [
        { name: "advance run", does: "Moves a run through SPEC, DESIGN, G1, BUILD, TEST, NEEDS_TOKEN, REVIEW, MERGE, G2, MONITOR and stops at NEEDS_HUMAN or HALTED.", access: "write", kind: "server-step", note: SERVER_NOTE },
        { name: "decide gate", does: "Applies approve-plan, approve-merge, request-changes, reject, resume-budget, ready from a signed-in person.", access: "write", kind: "server-step", note: SERVER_NOTE },
        { name: "read_pr, write_log, create_sandbox, stop_sandbox", does: "The Orchestrator's entries in the Gateway allowlist: read a pull request, write a log line, create and stop a sandbox.", access: "write", kind: "gateway-allowlist", note: "Declared in the allowlist table. Not called by the current code paths." },
      ],
      connections: ["OpenRouter (chat replies)", "Neon Postgres", "Better Auth session"],
      canDo: ["Plan the run and route work to the other agents.", "Stop a run at a gate and ask a person.", "Stop a run that reaches the spend cap.", "Refuse requests to skip the sandbox or add write calls."],
      cannotDo: ["See a customer token.", "Change the generated code.", "Approve its own gates. Only a signed-in person, or the account's auto policy, does that."],
      rules: ["Stay on this integration.", "Never agree to skip the sandbox, add write calls or bypass a gate.", "Two short sentences in chat.", "Kill switch is checked at start and on every approval."],
      context: {
        receives: "The run state, the plan, spend so far and each agent's handoff, read from the run record in Neon.",
        keeps: "Nothing in a conversation window. The whole run record is saved after every step, so any request can resume from the last good step.",
        memory: "Writes steps, decisions and a memory line per finished step to Neon. These are shown to people in the Agents view. They are not sent back into any prompt.",
      },
      decisions: ["Is the spend under the cap before each model agent runs?", "Does the review policy or a failed check need a person?", "Did the last agent hand work back, or should the run stop at NEEDS_HUMAN?"],
      guardrails: ["spend-cap", "approval-gates", "kill-switch", "chat-guard", "audit-log", "access-control"],
    },
    {
      ...base("doc-reader"),
      liveRole: "model",
      summary: "Turns API documentation into a typed JSON spec: base URL, auth, three to five GET endpoints, pagination, rate limits, errors and scopes. It is the only agent that sees the raw docs.",
      liveChain: agentModels("doc-reader"),
      escalation: null,
      runsIn: ["One OpenRouter call from the Nest API", "Docs are fetched first by Nest server code"],
      prompt: { kind: "system", text: DOC_READER_SYSTEM, source: "live.ts, DOC_READER_SYSTEM", note: "The user message is the integration name, the list of docs pages read, then the docs text (at most 52,000 characters)." },
      tools: [
        { name: "none", does: "The Doc Reader has no tools. It cannot reach the network.", access: "read", kind: "model-tool", note: "Roster: tools none. The Gateway allowlist for this role is an empty list." },
        { name: "gatherDocs", does: "Fetches the docs page, its markdown alternate, /llms.txt and up to 7 linked pages over https, with an 8 second timeout each, and trims them.", access: "read", kind: "server-step", note: SERVER_NOTE },
      ],
      connections: ["OpenRouter (the one model call)", "The vendor's public docs site, fetched by Nest server code"],
      canDo: ["Read docs text and write a spec.", "Say in notes what the docs do not document."],
      cannotDo: ["Call any tool or API.", "Reach the network.", "See a token or any customer data.", "Put a write endpoint in the spec. normaliseSpec drops every non-GET endpoint."],
      rules: ["Only GET endpoints. Never include writes.", "Pick three to five endpoints: the current user, users with roles, one usage signal.", "Examples follow the documented field names exactly, at most 8 fields per object.", "Use only facts from the docs. If something is not documented, say so in notes.", "Answer under 2500 words, as one JSON object with no prose."],
      context: {
        receives: "The integration name and the trimmed docs text. Raw docs stay in this role. Later agents get the spec, not the docs.",
        keeps: "Nothing between calls. One stateless call per run.",
        memory: "Writes one decision to Neon: which endpoints it read and why. Shown in the Agents view, not fed back to any model.",
      },
      decisions: ["Which three to five GET endpoints give users and usage.", "What the pagination style is and which field holds the next cursor.", "Which required query filters to pass."],
      guardrails: ["docs-intake", "docs-as-data", "read-only-spec", "spend-cap", "model-limits", "data-minimisation"],
    },
    {
      ...base("architect"),
      liveRole: "model",
      summary: "Takes the spec and writes the TRD, HLD and LLD and a five to seven step plan. The design is the document a person approves at the plan gate.",
      liveChain: agentModels("architect"),
      escalation: null,
      runsIn: ["One OpenRouter call from the Nest API"],
      prompt: { kind: "system", text: ARCHITECT_SYSTEM, source: "live.ts, ARCHITECT_SYSTEM", note: "The user message is the integration name and the spec with its example response bodies removed." },
      tools: [
        { name: "none", does: "On Live runs the Architect has no tools. It returns one JSON object.", access: "read", kind: "model-tool", note: "Roster says gateway. In Live code the call carries no tools." },
        { name: "read_repo, write_design", does: "The Architect's entries in the Gateway allowlist: read the repo for reuse, save the design.", access: "write", kind: "gateway-allowlist", note: "write_design is called by the Gateway pipeline. Not called on Live runs." },
      ],
      connections: ["OpenRouter (the one model call)"],
      canDo: ["Write the TRD, HLD, LLD, risk line and plan steps from the spec."],
      cannotDo: ["See a token.", "Open a sandbox.", "Touch GitHub or production.", "See the raw docs or the spec's example bodies."],
      rules: ["Read-only integration that syncs users and usage into CloudEagle.", "TRD 150 to 300 words, HLD 60 to 140, LLD 100 to 220, risk one sentence.", "Safeguards named in the TRD: sandbox first, human gates before merge and production.", "Plain words. No em dashes or en dashes."],
      context: {
        receives: "The spec and the integration name only.",
        keeps: "Nothing between calls.",
        memory: "The design is saved on the run record. A person can read it and request changes at the plan gate.",
      },
      decisions: ["File layout and ApiClient methods.", "Retry policy and pagination loop.", "How the API's fields map into user and usage rows."],
      guardrails: ["spend-cap", "model-limits", "approval-gates", "data-minimisation"],
    },
    {
      ...base("developer"),
      liveRole: "model",
      summary: "Writes four TypeScript files: client.ts, resources.ts, sync.ts and client.test.ts. When the sandbox or the real API rejects them, it gets the failures and writes them again.",
      liveChain: devChain,
      escalation: REPAIR_ESCALATION,
      runsIn: ["One OpenRouter call per attempt from the Nest API", "The files it writes run later only inside Vercel Sandbox"],
      prompt: { kind: "system", text: DEVELOPER_SYSTEM, source: "live.ts, DEVELOPER_SYSTEM", note: "The user message is the spec as JSON plus the LLD. On a repair, the failing checks and the previous files are appended." },
      tools: [
        { name: "none", does: "The Developer has no tools. It returns file blocks as text, which Nest parses.", access: "read", kind: "model-tool", note: "Parsed by parseFiles. A file name is reduced to its base name." },
        { name: "write_code, read_spec, sandbox_dev", does: "The Developer's entries in the Gateway allowlist. Capped at 25 calls per run.", access: "write", kind: "gateway-allowlist", note: "write_code is called by the Gateway pipeline. Not called on Live runs." },
      ],
      connections: ["OpenRouter (one call per attempt)"],
      canDo: ["Write and rewrite the four files.", "Be sent the sandbox failures or the real API's error to fix."],
      cannotDo: ["Run its own code.", "See a token. The sandbox firewall adds it to outgoing requests.", "Write anything but GET calls.", "Merge, open a pull request or reach production."],
      rules: ["Output only file blocks. Only GET. No secrets in code.", "Retry only network errors, 429 and 5xx. Honour the retry header.", "Throw ApiError on other statuses. Never log the token.", "Pagination test must have a real page 2.", "A 403 or 404 on a per-member usage read counts as no usage for that member.", "Node type stripping rules: .ts imports, no enums, no default exports."],
      context: {
        receives: "The spec, the LLD, and on a repair the exact failures and its previous files.",
        keeps: "Nothing between calls. The files and the failure text live on the run record, and each repair sends them back in full.",
        memory: "The files are saved on the run. Repair count and the model that answered are recorded in the run state.",
      },
      decisions: ["Which model answers: the primary, a fallback, or the escalation model on a repair.", "How to fix each failed check.", "Whether the failure was a code bug (back to the Developer) or a platform error (not sent back)."],
      guardrails: ["read-only-spec", "static-review", "contract-tests", "real-page-two", "client-resilience", "spend-cap", "repair-caps", "model-limits"],
    },
    {
      ...base("tester"),
      liveRole: "code",
      summary: "On Live runs the Tester is plain code: it runs the generated files in Vercel Sandbox, first against fake responses and then against the real API, and records the result.",
      liveChain: [],
      escalation: null,
      runsIn: ["Vercel Sandbox, a throwaway box per stage", "Nest API for the orchestration"],
      prompt: none("none on Live", `No model runs the Tester on Live. In the Gateway pipeline a model answers with this shared prompt: "${PIPELINE_SYSTEM}"`),
      tools: [
        { name: "sandbox_contract", does: "Install tools, tsc strict, vitest, then the contract harness against fake responses. Network limited to registry.npmjs.org.", access: "read", kind: "server-step", note: SERVER_NOTE },
        { name: "sandbox_live_read", does: "Runs the generated sync once against the real API. Network limited to the vendor host, GET and HEAD, token injected by the firewall.", access: "read", kind: "server-step", note: SERVER_NOTE },
        { name: "run_uat, write_check, read_code", does: "The Tester's entries in the Gateway allowlist.", access: "write", kind: "gateway-allowlist", note: "run_uat is called by the Gateway pipeline." },
      ],
      connections: ["Vercel Sandbox", "The vendor API, inside the sandbox only"],
      canDo: ["Report pass or fail with the checks, counts and logs."],
      cannotDo: ["Change the code.", "Call anything outside the allowlisted host.", "Send any method but GET or HEAD.", "Keep the token. The result is discarded if the token appears in output."],
      rules: ["Contract stage first, live read second.", "Only a code bug goes back to the Developer. A 401 asks for a new token. A platform error stops with a clear message.", "The live read must return at least one user to pass."],
      context: { receives: "The generated files and the spec.", keeps: "Nothing. Results are saved on the run record and in the audit log.", memory: "Audit events sandbox_contract and sandbox_live_read with the checks and counts." },
      decisions: ["Pass or fail per check.", "Whose problem a failure is: the code, the token or the platform."],
      guardrails: ["sandbox-only", "two-stage-sandbox", "get-head-only", "credential-isolation", "contract-tests", "real-page-two", "audit-log"],
    },
    {
      ...base("qa"),
      liveRole: "code",
      summary: "On Live runs QA is the static review: seven deterministic checks on the generated files. In the Gateway pipeline a model also reviews the diff.",
      liveChain: [],
      escalation: null,
      runsIn: ["Nest API (static review)"],
      prompt: none("none on Live", `No model runs QA on Live. In the Gateway pipeline a model answers with this shared prompt: "${PIPELINE_SYSTEM}"`),
      tools: [
        { name: "staticReview", does: "Checks Files, Read only, Strip-types safe, Retries on 429, Pagination, No token in logs, No hardcoded secret.", access: "read", kind: "server-step", note: SERVER_NOTE },
        { name: "read_diff, write_review", does: "QA's entries in the Gateway allowlist.", access: "write", kind: "gateway-allowlist", note: "write_review is called by the Gateway pipeline." },
      ],
      connections: ["None on Live"],
      canDo: ["Fail a run that has a write call, a secret, or missing retries or pagination."],
      cannotDo: ["See secrets.", "Run a sandbox.", "Stand in for a required human review."],
      rules: ["Any failed check sends the code back to the Developer."],
      context: { receives: "The generated files and the spec.", keeps: "Nothing.", memory: "The check results are kept on the run record." },
      decisions: ["Pass or fail on each of the seven checks."],
      guardrails: ["static-review", "read-only-spec"],
    },
    {
      ...base("devops"),
      liveRole: "code",
      summary: "On Live runs DevOps is plain code: it opens a pull request on GitHub, waits for every check on the head commit, and merges when they are all green. With the account's review policy on auto it merges by itself. With review on it asks a person to approve the merge.",
      liveChain: [],
      escalation: null,
      runsIn: ["Nest API, calling the GitHub REST API"],
      prompt: none("none on Live", `No model runs DevOps on Live. In the Gateway pipeline a model answers with this shared prompt: "${PIPELINE_SYSTEM}"`),
      tools: [
        { name: "open pull request", does: "Creates a branch, a commit and a pull request on nest-integrations-demo/integrations through GitHub's git data API, with the files under integrations/<name>/.", access: "write", kind: "server-step", note: SERVER_NOTE },
        { name: "read checks", does: "Reads every workflow run on the pull request head commit. Requires the repository's Nest integrations workflow to have run, and every workflow to finish green.", access: "read", kind: "server-step", note: SERVER_NOTE },
        { name: "merge pull request", does: "Merges the pull request when all checks are green and the policy is auto, or after a person approves.", access: "write", kind: "server-step", note: SERVER_NOTE },
        { name: "promote", does: "Marks the integration Live with the real records from the live read. No sample rows.", access: "write", kind: "server-step", note: SERVER_NOTE },
        { name: "merge_pr, flip_pointer, create_runner", does: "DevOps entries in the Gateway allowlist.", access: "write", kind: "gateway-allowlist", note: "flip_pointer is called by the Gateway pipeline." },
      ],
      connections: ["GitHub REST API with a token from the server environment or from Settings"],
      canDo: ["Open and merge a pull request in the one integrations repository."],
      cannotDo: ["Merge while checks are red or still running.", "Touch any other repository.", "See the customer's token. It holds only the GitHub token."],
      rules: ["Open the pull request only after the live read passes.", "If no GitHub token is available, stop with Waiting for GitHub instead of faking a pull request.", "A failed check stops the run for a person. It is never merged on red."],
      context: { receives: "The generated files from the run record.", keeps: "Nothing.", memory: "The pull request number, URL, branch, check state and commit ids are saved on the run." },
      decisions: ["Whether GitHub access is available.", "Whether every check is green.", "Merge now (policy auto) or wait for a person (review on)."],
      guardrails: ["pr-and-ci", "approval-gates", "audit-log", "rollback"],
    },
    {
      ...base("monitor"),
      liveRole: "code",
      summary: "In this prototype the Monitor is a status view, not a watcher. After a merge it records the real record count from the last live read. It does not poll the vendor API again and does not detect API drift.",
      liveChain: [],
      escalation: null,
      runsIn: ["Nest API"],
      prompt: none("none on Live", `No model runs the Monitor on Live. In the Gateway pipeline a model answers with this shared prompt: "${PIPELINE_SYSTEM}"`),
      tools: [
        { name: "read_logs, write_alert", does: "The Monitor's entries in the Gateway allowlist. read_logs is called by the Gateway pipeline when a version is activated.", access: "read", kind: "gateway-allowlist", note: "Not called on Live runs." },
      ],
      connections: ["Neon Postgres"],
      canDo: ["Show sync status from run data."],
      cannotDo: ["Change code.", "Flip the production pointer.", "Detect real API drift. Not implemented.", "Measure latency or success rate over time. Those fields are not measured."],
      rules: ["Report health to the Orchestrator."],
      context: { receives: "Run and sync records from Neon.", keeps: "Nothing.", memory: "A memory line per finished step." },
      decisions: ["None made by a model on Live."],
      guardrails: ["drift-monitor"],
    },
  ] satisfies AgentProfile[];
})();
