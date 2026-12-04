export const INTEGRATIONS_REPO = "nest-integrations-demo/integrations";
const REPO = INTEGRATIONS_REPO;

export interface GitFile {
  path: string;
  content: string;
}

export interface PullRequestResult {
  number: number;
  url: string;
  sha: string;
  branch: string;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function headers(token: string): HeadersInit {
  return {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "content-type": "application/json",
    "user-agent": "nest",
  };
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const body = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    const message = typeof body.message === "string" ? body.message : `GitHub returned ${response.status}.`;
    throw new Error(message);
  }
  return body;
}

export async function publishIntegrationPullRequest(
  input: { title: string; body: string; files: GitFile[]; branch?: string; token?: string },
  fetchImpl: FetchLike = fetch,
): Promise<PullRequestResult> {
  const token = input.token || process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is not set.");
  const auth = headers(token);
  const baseRef = await readJson(await fetchImpl(`https://api.github.com/repos/${REPO}/git/ref/heads/main`, { headers: auth }));
  const baseSha = String((baseRef.object as { sha?: string } | undefined)?.sha ?? "");
  const baseCommit = await readJson(await fetchImpl(`https://api.github.com/repos/${REPO}/git/commits/${baseSha}`, { headers: auth }));
  const baseTree = String((baseCommit.tree as { sha?: string } | undefined)?.sha ?? "");
  const tree = [];
  for (const file of input.files) {
    const blob = await readJson(
      await fetchImpl(`https://api.github.com/repos/${REPO}/git/blobs`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ content: file.content, encoding: "utf-8" }),
      }),
    );
    tree.push({ path: file.path, mode: "100644", type: "blob", sha: String(blob.sha) });
  }
  const nextTree = await readJson(
    await fetchImpl(`https://api.github.com/repos/${REPO}/git/trees`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ base_tree: baseTree, tree }),
    }),
  );
  const commit = await readJson(
    await fetchImpl(`https://api.github.com/repos/${REPO}/git/commits`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ message: input.title, tree: String(nextTree.sha), parents: [baseSha] }),
    }),
  );
  const sha = String(commit.sha);
  const preferred = input.branch?.replace(/[^a-z0-9/_-]/gi, "").replace(/^\/+|\/+$/g, "") || `nest/calendly-read-${sha.slice(0, 7)}`;
  let branch = preferred;
  const created = await fetchImpl(`https://api.github.com/repos/${REPO}/git/refs`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha }),
  });
  if (!created.ok) {
    branch = `${preferred}-${sha.slice(0, 7)}`;
    await readJson(
      await fetchImpl(`https://api.github.com/repos/${REPO}/git/refs`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ ref: `refs/heads/${branch}`, sha }),
      }),
    );
  } else {
    await created.json().catch(() => ({}));
  }
  const pull = await readJson(
    await fetchImpl(`https://api.github.com/repos/${REPO}/pulls`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ title: input.title, head: branch, base: "main", body: input.body }),
    }),
  );
  return { number: Number(pull.number), url: String(pull.html_url), sha, branch };
}

export async function mergeIntegrationPullRequest(number: number, fetchImpl: FetchLike = fetch, tokenOverride?: string): Promise<{ sha: string }> {
  const token = tokenOverride || process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is not set.");
  const merged = await readJson(
    await fetchImpl(`https://api.github.com/repos/${REPO}/pulls/${number}/merge`, {
      method: "PUT",
      headers: headers(token),
      body: JSON.stringify({ merge_method: "merge" }),
    }),
  );
  return { sha: String(merged.sha) };
}

export type CiCheckStatus = "pass" | "fail" | "pending";

export interface PullRequestCheck {
  name: string;
  status: CiCheckStatus;
}

export interface PullRequestChecks {
  ciUrl: string | null;
  /** Overall conclusion. Never "pass" if any required or reported check failed. */
  status: CiCheckStatus;
  checks: PullRequestCheck[];
}

const BAD_CONCLUSIONS = new Set(["failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale"]);
const GOOD_CONCLUSIONS = new Set(["success", "skipped", "neutral"]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function conclusionStatus(status: unknown, conclusion: unknown): CiCheckStatus {
  const state = String(status ?? "");
  const end = String(conclusion ?? "");
  if (BAD_CONCLUSIONS.has(end)) return "fail";
  if (state && state !== "completed") return "pending";
  if (GOOD_CONCLUSIONS.has(end)) return "pass";
  return "pending";
}

function rollupChecks(checks: PullRequestCheck[]): CiCheckStatus {
  if (checks.some((check) => check.status === "fail")) return "fail";
  if (!checks.length || checks.some((check) => check.status === "pending")) return "pending";
  return "pass";
}

/** One line for chat and the pull request card. No em or en dashes. */
export function formatCheckSummary(checks: PullRequestCheck[], overall?: CiCheckStatus): string {
  const parts = checks.map((check) => {
    const word = check.status === "pass" ? "passed" : check.status === "fail" ? "failed" : "is still running";
    return `${check.name} ${word}`;
  });
  if (!parts.length) {
    if (overall === "fail") return "A required check failed.";
    if (overall === "pass") return "All required checks passed.";
    return "CI has not reported a check yet.";
  }
  return parts.join(". ") + ".";
}

function requestInit(token: string): RequestInit {
  return { headers: headers(token), cache: "no-store" };
}

export async function readPullRequestChecks(
  input: { number: number; sha: string; branch: string; token?: string; requireWorkflow?: string },
  fetchImpl: FetchLike = fetch,
): Promise<PullRequestChecks> {
  const token = input.token || process.env.GITHUB_TOKEN;
  const pendingUrl = `https://github.com/${REPO}/actions?query=branch%3A${encodeURIComponent(input.branch)}`;
  const pending: PullRequestChecks = {
    ciUrl: token ? pendingUrl : null,
    status: "pending",
    checks: [{ name: input.requireWorkflow ?? "CI", status: "pending" }],
  };
  if (!token) return { ...pending, ciUrl: null };
  const auth = requestInit(token);
  try {
    const [runResponse, checkResponse] = await Promise.all([
      fetchImpl(`https://api.github.com/repos/${REPO}/actions/runs?head_sha=${encodeURIComponent(input.sha)}&per_page=100`, auth),
      fetchImpl(`https://api.github.com/repos/${REPO}/commits/${encodeURIComponent(input.sha)}/check-runs?per_page=100&filter=latest`, auth),
    ]);
    const runsBody = await readJsonLoose(runResponse);
    const checksBody = await readJsonLoose(checkResponse);
    const rawRuns = Array.isArray(runsBody?.workflow_runs) ? (runsBody!.workflow_runs as unknown[]) : [];
    const workflowRuns = rawRuns
      .map((item) => asRecord(item))
      .filter((item): item is Record<string, unknown> => Boolean(item))
      .filter((item) => !item.head_sha || String(item.head_sha) === input.sha)
      .map((item) => ({
        name: String(item.name ?? "CI"),
        status: conclusionStatus(item.status, item.conclusion),
        html_url: typeof item.html_url === "string" ? item.html_url : null,
      }));
    const rawChecks = Array.isArray(checksBody?.check_runs) ? (checksBody!.check_runs as unknown[]) : [];
    const jobRuns = rawChecks
      .map((item) => asRecord(item))
      .filter((item): item is Record<string, unknown> => Boolean(item))
      .filter((item) => !item.head_sha || String(item.head_sha) === input.sha)
      .map((item) => ({
        name: String(item.name ?? "check"),
        status: conclusionStatus(item.status, item.conclusion),
        html_url: typeof item.html_url === "string" ? item.html_url : null,
      }));

    const named = workflowRuns.length ? workflowRuns : jobRuns;
    let checks: PullRequestCheck[] = named.map(({ name, status }) => ({ name, status }));
    if (input.requireWorkflow && !checks.some((check) => check.name === input.requireWorkflow)) {
      checks = [...checks, { name: input.requireWorkflow, status: "pending" }];
    }
    if (!checks.length) return pending;

    const failedJob = jobRuns.find((item) => item.status === "fail");
    const failedWorkflow = workflowRuns.find((item) => item.status === "fail");
    let status = rollupChecks(checks);
    // A failed Actions job is a failed check even if a sibling workflow (for example Demo API sample) passed.
    if (failedJob || failedWorkflow) status = "fail";
    if (input.requireWorkflow && !workflowRuns.some((item) => item.name === input.requireWorkflow) && !jobRuns.some((item) => item.name === input.requireWorkflow)) {
      if (status !== "fail") status = "pending";
    }
    const failedUrl = failedWorkflow?.html_url ?? failedJob?.html_url;
    const required = workflowRuns.find((item) => item.name === input.requireWorkflow);
    const ciUrl = failedUrl ?? required?.html_url ?? named[0]?.html_url ?? pendingUrl;
    return { ciUrl, status, checks };
  } catch {
    return pending;
  }
}

async function readJsonLoose(response: Response): Promise<Record<string, unknown> | null> {
  if (!response.ok) return null;
  try {
    const body = (await response.json()) as unknown;
    return asRecord(body);
  } catch {
    return null;
  }
}

/** Whether a token can push to the integrations repo. Reads only; never logs the token. */
export async function githubPushAccess(token: string, fetchImpl: FetchLike = fetch): Promise<{ ok: boolean; login: string | null; reason: string }> {
  try {
    const repo = await fetchImpl(`https://api.github.com/repos/${REPO}`, { headers: headers(token) });
    if (repo.status === 401) return { ok: false, login: null, reason: "GitHub rejected this token." };
    if (!repo.ok) return { ok: false, login: null, reason: `This token cannot see ${REPO}.` };
    const body = (await repo.json()) as { permissions?: { push?: boolean } };
    const user = await fetchImpl("https://api.github.com/user", { headers: headers(token) });
    const login = user.ok ? String(((await user.json()) as { login?: string }).login ?? "") || null : null;
    const scopes = repo.headers.get("x-oauth-scopes");
    if (scopes !== null && !/(^|,\s*)(repo|public_repo)(\s*,|$)/.test(scopes)) {
      return { ok: false, login, reason: "This classic token has no repo or public_repo scope, so it cannot open a pull request." };
    }
    if (!body.permissions?.push) return { ok: false, login, reason: `This token can read ${REPO} but cannot push to it. It needs Contents and Pull requests set to read and write.` };
    return { ok: true, login, reason: "" };
  } catch {
    return { ok: false, login: null, reason: "GitHub could not be reached." };
  }
}
