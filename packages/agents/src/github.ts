const REPO = "nest-integrations-demo/integrations";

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
  input: { title: string; body: string; files: GitFile[]; branch?: string },
  fetchImpl: FetchLike = fetch,
): Promise<PullRequestResult> {
  const token = process.env.GITHUB_TOKEN;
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

export async function mergeIntegrationPullRequest(number: number, fetchImpl: FetchLike = fetch): Promise<{ sha: string }> {
  const token = process.env.GITHUB_TOKEN;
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
  input: { number: number; sha: string; branch: string },
  fetchImpl: FetchLike = fetch,
): Promise<{ ciUrl: string | null; checks: Array<{ name: string; status: string }> }> {
  const token = process.env.GITHUB_TOKEN;
  const pending = `https://github.com/${REPO}/actions?query=branch%3A${encodeURIComponent(input.branch)}`;
  if (!token) return { ciUrl: null, checks: [{ name: "CI", status: "pending" }] };
  const auth = headers(token);
  try {
    const runs = await readJson(
      await fetchImpl(`https://api.github.com/repos/${REPO}/actions/runs?head_sha=${input.sha}`, { headers: auth }),
    );
    const list = Array.isArray(runs.workflow_runs) ? (runs.workflow_runs as Array<Record<string, unknown>>) : [];
    const latest = list[0];
    if (!latest) return { ciUrl: pending, checks: [{ name: "CI", status: "pending" }] };
    const conclusion = String(latest.conclusion ?? latest.status ?? "pending");
    const status = conclusion === "success" ? "pass" : conclusion === "failure" ? "fail" : "pending";
    return {
      ciUrl: typeof latest.html_url === "string" ? latest.html_url : pending,
      checks: [{ name: String(latest.name ?? "CI"), status }],
    };
  } catch {
    return { ciUrl: pending, checks: [{ name: "CI", status: "pending" }] };
  }
}
