import { describe, expect, it } from "vitest";
import { can, navForRole } from "@/lib/permissions";
import { HR_FORMS, HR_SAMPLE_CARDS, isHrPreviewPhoto } from "@/lib/hr-preview";

describe("HR documentation preview", () => {
  it("shows Documentation for owners, scoped restaurant admins and HR delegates", () => {
    expect(navForRole("owner")).toContainEqual({ key: "documentation", href: "/documentation", mobile: false, capability: "viewHrPreview" });
    expect(navForRole("accountant").some((item) => item.key === "documentation")).toBe(false);
    expect(can("accountant", "viewHrPreview")).toBe(false);
    expect(can("restaurant_admin", "viewHrPreview")).toBe(true);
    expect(navForRole("restaurant_admin").some((item) => item.key === "documentation")).toBe(true);
    expect(can(null, "viewHrPreview")).toBe(false);
  });
  it("provides twelve unique Ukrainian forms with distinct fields and separate sample profiles", () => {
    expect(HR_FORMS.map(({ id }) => id)).toEqual(["safety", "employee-consent", "nda", "employment", "data-consent", "liability", "p2", "hiring-order", "dismissal-order", "hiring-application", "dismissal-application", "job-instruction"]);
    expect(new Set(HR_SAMPLE_CARDS.map(({ id }) => id)).size).toBe(2);
    for (const { fields } of HR_FORMS) {
      expect(fields.some(([id]) => id === "name")).toBe(true);
      expect(new Set(fields.map(([id]) => id)).size).toBe(fields.length);
    }
  });
  it("accepts only supported, nonempty images within the preview limit", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) expect(isHrPreviewPhoto({ type, size: 1 })).toBe(true);
    for (const file of [{ type: "image/svg+xml", size: 1 }, { type: "image/jpeg", size: 0 }, { type: "image/png", size: 8388609 }]) {
      expect(isHrPreviewPhoto(file)).toBe(false);
    }
  });
});
