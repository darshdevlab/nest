import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { auditEventWhen, formatStamp } from "../../web/src/lib/format";

describe("audit event time", () => {
  it("shows an IST stamp when createdAt is present", () => {
    const createdAt = "2026-12-03T09:25:00.000Z";
    const when = auditEventWhen(createdAt);
    expect(when).toBe(formatStamp(createdAt));
    expect(when).toContain("14:55");
    expect(when).toContain("2026");
    expect(when).not.toContain("Time not recorded");
    expect(when).not.toContain("09:25");
  });

  it("stays quiet only when createdAt is missing", () => {
    expect(auditEventWhen(undefined)).toBe("Time not recorded");
    expect(auditEventWhen(null)).toBe("Time not recorded");
    expect(auditEventWhen("")).toBe("Time not recorded");
  });

  it("does not hardcode a missing time on rows that can carry createdAt", () => {
    const source = readFileSync(new URL("../../web/src/components/audit-view.tsx", import.meta.url), "utf8");
    expect(source).not.toContain("Time not recorded");
    expect(source).toContain("auditEventWhen(event.createdAt)");
  });
});
