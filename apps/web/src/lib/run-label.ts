const labels: Record<string, string> = {
  INTAKE: "Starting",
  SPEC: "Reading the docs",
  DESIGN: "Writing the design",
  G1: "Waiting for spec review",
  BUILD: "Writing the client",
  TEST: "Running in the sandbox",
  REVIEW: "QA review",
  G2: "Waiting to promote",
  MERGE: "Waiting to merge",
  ACTIVATE: "Promoting",
  MONITOR: "Watching production",
  NEEDS_HUMAN: "Needs a person",
  NEEDS_TOKEN: "Needs an API token",
  NEEDS_KEY: "Add a key",
  NEEDS_GITHUB: "Waiting for GitHub access to open the pull request",
  HALTED: "Stopped by the kill switch",
};

export function runLabel(state: string): string {
  return labels[state] ?? state;
}
