import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { hrCommand, hrFieldsValid } from "@/lib/hr-documents";
import { normalizeHrPhoto } from "@/lib/hr-photo.server";

describe("private HR persistence inputs", () => {
  it("will not accept an organization or owner claimed by the client", () => {
    const payload = { action: "create", name: "Sample employee", position: "", department: "" };
    expect(hrCommand.safeParse(payload).success).toBe(true);
    expect(hrCommand.safeParse({ ...payload, organization_id: "other" }).success).toBe(false);
  });
  it("accepts the reviewed form fields and refuses other keys", () => {
    expect(hrFieldsValid("p2", { companyCode: "test", military: "", hrOfficer: "Sample" })).toBe(true);
    expect(hrFieldsValid("liability", { annexDate: "2026-12-16" })).toBe(true);
    expect(hrFieldsValid("employment", { workplace: "Sample", hourlyRate: "100" })).toBe(true);
    expect(hrFieldsValid("safety", { copyNumber: "5" })).toBe(true);
    expect(hrFieldsValid("p2", { other: "data" })).toBe(false);
    expect(hrFieldsValid("other", {})).toBe(false);
  });
  it("normalizes a synthetic photo, strips metadata, and rejects non-images", async () => {
    const input = await sharp({ create: { width: 1000, height: 700, channels: 3, background: "#9ab" } }).png().withMetadata().toBuffer();
    const jpeg = await normalizeHrPhoto(input);
    const result = await sharp(jpeg).metadata();
    expect(result.format).toBe("jpeg");
    expect(result.width).toBe(800);
    expect(result.exif).toBeUndefined();
    await expect(normalizeHrPhoto(Buffer.from("not an image"))).rejects.toThrow();
  });
});
