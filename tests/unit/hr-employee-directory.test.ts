import { describe, expect, it } from "vitest";
import { hrDirectoryStatus } from "@/lib/hr-employee-directory";
describe("owner employee-access directory", () => {
  it("distinguishes active, pending, withdrawn and mismatched HR identities", () => {
    const identity = { app_metadata: { cc_scope: "hr_only" }, email_confirmed_at: "2026-12-17T09:00:00Z" };
    expect(hrDirectoryStatus(true, identity)).toBe("active");
    expect(hrDirectoryStatus(true, { ...identity, email_confirmed_at: undefined })).toBe("pending");
    expect(hrDirectoryStatus(false, identity)).toBe("disabled");
    expect(hrDirectoryStatus(true, { ...identity, banned_until: "2099-12-17T09:00:00Z" })).toBe("disabled");
    expect(hrDirectoryStatus(true, null)).toBe("unavailable");
    expect(hrDirectoryStatus(true, { ...identity, app_metadata: {} })).toBe("unavailable");
  });
});
