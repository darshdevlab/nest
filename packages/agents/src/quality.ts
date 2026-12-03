const CHECKS: Array<{ name: string; pattern: RegExp }> = [
  { name: "typed client", pattern: /:\s*(string|number|boolean)|interface\s+\w+|type\s+\w+\s*=/ },
  { name: "auth", pattern: /authorization|bearer/i },
  { name: "users", pattern: /\/users\/me/ },
  { name: "usage", pattern: /usage|logins/i },
  { name: "pagination", pattern: /next_page_token|pagination/i },
  { name: "retries and rate limits", pattern: /429|retry/i },
  { name: "error handling", pattern: /throw\s+|Error/ },
  { name: "logging", pattern: /console\.|logCall|logger/ },
];

export function qualityGaps(source: string): string[] {
  return CHECKS.filter((check) => !check.pattern.test(source)).map((check) => check.name);
}
