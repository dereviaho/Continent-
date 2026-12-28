import { describe, expect, it } from "vitest";
import { can, CAPABILITIES, navForRole, ROLES, type Capability } from "@/lib/permissions";
import { hrPathAllowed, isHrOnly } from "@/lib/hr-scope";
describe("Documentation-only identity", () => {
  it("has no assignable legacy role, unrelated capabilities or navigation", () => {
    expect(ROLES).not.toContain("hr_editor");
    expect(navForRole("hr_editor").map((item) => item.href)).toEqual(["/documentation"]);
    for (const key of Object.keys(CAPABILITIES) as Capability[]) expect(can("hr_editor", key)).toBe(key === "viewHrPreview" || key === "manageCollection" || key === "exportCollection");
    expect(can("restaurant_admin", "viewHrPreview")).toBe(true);
    expect(navForRole("restaurant_admin").some((item) => item.href === "/documentation")).toBe(true);
    expect(can("accountant", "viewHrPreview")).toBe(false);
  });
  it("uses a narrow path allowlist without prefix tricks", () => {
    expect(isHrOnly({ cc_scope: "hr_only" })).toBe(true);
    expect(isHrOnly({ role: "hr_editor" })).toBe(false);
    expect(hrPathAllowed("/documentation")).toBe(true);
    expect(hrPathAllowed("/collection")).toBe(true);
    expect(hrPathAllowed("/api/collection")).toBe(true);
    expect(hrPathAllowed("/api/collection/export")).toBe(true);
    expect(hrPathAllowed("/api/documentation")).toBe(true);
    for (const path of ["/", "/invoices", "/api/invoices", "/api/export/invoice-workbook", "/documentation/other", "/api/documentation-else", "/settings"]) {
      expect(hrPathAllowed(path)).toBe(false);
    }
  });
});
