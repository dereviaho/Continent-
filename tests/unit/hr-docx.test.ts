import { describe, expect, it } from "vitest";
import { makeHrDocx } from "@/lib/hr-docx.server";
import { hrCommand } from "@/lib/hr-documents";
import { HR_FORMS } from "@/lib/hr-preview";

describe("HR draft downloads and card removal", () => {
  it("creates one Word package for each of seven blank templates and saved drafts", async () => {
    for (const { id } of HR_FORMS) {
      for (const fields of [null, { name: "Зразок < &", extra: "рядок 1\nрядок 2" }]) {
        const bytes = await makeHrDocx(id, fields);
        expect(bytes.subarray(0, 4).toString("hex")).toBe("504b0304");
        expect(bytes.includes(Buffer.from("word/document.xml"))).toBe(true);
      }
    }
    await expect(makeHrDocx("absent", {})).rejects.toThrow();
  });
  it("requires explicit confirmation on the targeted card action", () => {
    const card = "87efe26c-9f98-4657-9b1e-89ba82463dc5";
    expect(hrCommand.safeParse({ action: "deleteCard", card, confirmed: true }).success).toBe(true);
    expect(hrCommand.safeParse({ action: "deleteCard", card, confirmed: false }).success).toBe(false);
    expect(hrCommand.safeParse({ action: "deleteCard", card }).success).toBe(false);
  });
});
