/** Shows a last active date, or "never" when the API had none (empty or the 1970 placeholder). */
export function lastActiveLabel(value: string | null | undefined, full = false): string {
  if (!value || value.startsWith("1970-01-01")) return "never";
  return full ? value : value.slice(0, 10);
}
