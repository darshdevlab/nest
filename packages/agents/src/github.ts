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

export async function readPullRequestChecks(
  input: { number: number; sha: string; branch: string; token?: string; requireWorkflow?: string },
  fetchImpl: FetchLike = fetch,
): Promise<{ ciUrl: string | null; checks: Array<{ name: string; status: string }> }> {
  const token = input.token || process.env.GITHUB_TOKEN;
  const pending = `https://github.com/${REPO}/actions?query=branch%3A${encodeURIComponent(input.branch)}`;
  if (!token) return { ciUrl: null, checks: [{ name: "CI", status: "pending" }] };
  const auth = headers(token);
  try {
    const runs = await readJson(
      await fetchImpl(`https://api.github.com/repos/${REPO}/actions/runs?head_sha=${input.sha}`, { headers: auth }),
    );
    const list = Array.isArray(runs.workflow_runs) ? (runs.workflow_runs as Array<Record<string, unknown>>) : [];
    if (!list.length) return { ciUrl: pending, checks: [{ name: "CI", status: "pending" }] };
    if (input.requireWorkflow && !list.some((item) => item.name === input.requireWorkflow)) {
      return { ciUrl: pending, checks: [{ name: input.requireWorkflow, status: "pending" }] };
    }
    // Every workflow on the head commit must finish green. The Nest integrations workflow is the one shown.
    const main = list.find((item) => item.name === "Nest integrations") ?? list[0];
    const failed = list.some((item) => ["failure", "cancelled", "timed_out", "action_required", "startup_failure"].includes(String(item.conclusion ?? "")));
    const done = list.every((item) => item.status === "completed");
    const green = done && list.every((item) => ["success", "skipped", "neutral"].includes(String(item.conclusion ?? "")));
    const status = failed ? "fail" : green ? "pass" : "pending";
    return {
      ciUrl: typeof main.html_url === "string" ? main.html_url : pending,
      checks: [{ name: String(main.name ?? "CI"), status }],
    };
  } catch {
    return { ciUrl: pending, checks: [{ name: "CI", status: "pending" }] };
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
