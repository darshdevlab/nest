export const DEMO_REPO = "https://github.com/nest-integrations-demo/integrations";
export const DEMO_PR_URL = `${DEMO_REPO}/pull/1`;
export const DEMO_CI_URL = "https://github.com/nest-integrations-demo/integrations/actions/runs/47067407362";
export const DEMO_MERGE = "27b25526759fd541a732b9770d117cc9430006e9";
export const DEMO_BRANCH = "nest/demo-api-read";
export const DEMO_PR_TITLE = "Read Demo API items";

export const DEMO_COMMITS = [
  { id: "4cd831a55b5a04210e6adfa62ba3cc9fa619c06c", agent: "developer", reason: "Open the read client for GET /v1/items" },
  { id: "851370d56dfd614f670818656a708ec3024136a9", agent: "tester", reason: "Case items-empty failed: the client dropped an empty list" },
  { id: "03aa4ca44b65b1c6d7386d24262605bb90db4d91", agent: "developer", reason: "Keep an empty list after Tester case items-empty failed" },
  { id: "f75cba2eed95797fb897816d5f05ff211f804885", agent: "qa", reason: "Approve the read-only contract" },
  { id: "f64c1ebffc023a1e9d69c6896bbb5a7c98809581", agent: "devops", reason: "Add CI so the pull request can merge" },
] as const;

export function demoCommits(at: string) {
  return DEMO_COMMITS.map((commit) => ({
    id: commit.id,
    url: `${DEMO_REPO}/commit/${commit.id}`,
    agent: commit.agent,
    reason: commit.reason,
    at,
  }));
}

export function demoPullRequest(status: "open" | "merged" = "merged") {
  return {
    title: DEMO_PR_TITLE,
    number: 1,
    branch: DEMO_BRANCH,
    status,
    url: DEMO_PR_URL,
    mergeSha: DEMO_MERGE,
    ciUrl: DEMO_CI_URL,
    checks: [{ name: "items-empty", status: "pass" as const }],
    files: [] as Array<{ name: string; patch: string }>,
  };
}

export function demoPrCardBody() {
  return JSON.stringify({
    ...demoPullRequest("merged"),
    gate: "done",
    commits: demoCommits(""),
  });
}

export function demoAlertBody() {
  return JSON.stringify({
    title: "Pull request merged",
    body: "Read Demo API items #1 merged into main. CI passed (items-empty).",
    links: [
      { label: "View PR", href: DEMO_PR_URL },
      { label: "View CI run", href: DEMO_CI_URL },
    ],
  });
}

export function integrationPullRequest(label: string, status: "open" | "merged" = "open", subject = "users and memberships") {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "integration";
  return {
    title: `Read ${label} ${subject}`,
    number: 0,
    branch: `nest/${slug}-read`,
    status,
    url: null as string | null,
    mergeSha: null as string | null,
    ciUrl: null as string | null,
    checks: [{ name: "Sandbox", status: "pass" as const }],
    files: [] as Array<{ name: string; patch: string }>,
  };
}

export function integrationPrCard(label: string, status: "open" | "merged" = "open") {
  return JSON.stringify({ ...integrationPullRequest(label, status), gate: status === "merged" ? "done" : "brief", commits: [] });
}

export function planPullDetail(label: string, subject = "users and memberships") {
  const pr = integrationPullRequest(label, "open", subject);
  return `Read ${label} ${subject} on ${pr.branch}. Merge when the gates pass.`;
}

export function integrationAlert(label: string) {
  const pr = integrationPullRequest(label, "open");
  return JSON.stringify({
    title: "Pull request ready",
    body: `${label} is on branch ${pr.branch}. The GitHub link appears when the pull request is opened.`,
  });
}
