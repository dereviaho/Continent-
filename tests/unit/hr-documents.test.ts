import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { hrAttachmentInput, hrCommand, hrFieldsValid } from "@/lib/hr-documents";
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
  it("validates the two personnel orders as separate drafts", () => {
    expect(hrFieldsValid("hiring-order", { name: "Зразок", startDate: "2026-12-21", salary: "15000" })).toBe(true);
    expect(hrFieldsValid("dismissal-order", { name: "Зразок", endDate: "2026-12-22", legalBasis: "Приклад" })).toBe(true);
    expect(hrFieldsValid("hiring-application", { nameGenitive: "Зразка", registeredAddress: "Київ", attachment5: "Копія", startDate: "2026-12-22" })).toBe(true);
    expect(hrFieldsValid("dismissal-application", { endDate: "2026-12-22", reason: "Заява" })).toBe(true);
    expect(hrFieldsValid("dismissal-order", { unusedLeaveDays: "5", leaveFrom: "2026-01-01", leaveTo: "2026-12-22" })).toBe(true);
    expect(hrFieldsValid("hiring-order", { occupationCode: "5123", basisDate: "2026-12-22" })).toBe(true);
    expect(hrFieldsValid("hiring-order", { endDate: "2026-12-22" })).toBe(false);
    expect(hrFieldsValid("dismissal-order", { startDate: "2026-12-21" })).toBe(false);
  });
  it("accepts sanitary book pages, known forms and titled additional documents", () => {
    for (const document_key of ["sanitary", "p2", "employment", "hiring-order", "dismissal-order", "hiring-application", "dismissal-application"]) {
      expect(hrAttachmentInput.safeParse({ document_key, title: "" }).success).toBe(true);
    }
    expect(hrAttachmentInput.safeParse({ document_key: "other", title: "  Certificate  " }).data?.title).toBe("Certificate");
    expect(hrAttachmentInput.safeParse({ document_key: "other", title: " " }).success).toBe(false);
    expect(hrAttachmentInput.safeParse({ document_key: "profile", title: "Test" }).success).toBe(false);
  });
  it("keeps document scans readable at higher resolution without EXIF metadata", async () => {
    const input = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#9ab" } }).png().withMetadata().toBuffer();
    const jpeg = await normalizeHrPhoto(input, true);
    const result = await sharp(jpeg).metadata();
    expect(result.width).toBe(2400);
    expect(result.exif).toBeUndefined();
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
