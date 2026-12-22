import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { makeHrDocx } from "@/lib/hr-docx.server";
import { hrCommand, hrWorkplace } from "@/lib/hr-documents";
import { HR_FORMS } from "@/lib/hr-preview";

describe("HR draft downloads and card removal", () => {
  it("creates one Word package for each of the twelve blank templates and saved drafts", async () => {
    for (const { id } of HR_FORMS) {
      for (const fields of [null, { name: "Зразок < &", extra: "рядок 1\nрядок 2" }]) {
        const bytes = await makeHrDocx(id, fields);
        expect(bytes.subarray(0, 4).toString("hex")).toBe("504b0304");
        expect(bytes.includes(Buffer.from("word/document.xml"))).toBe(true);
      }
    }
    await expect(makeHrDocx("absent", {})).rejects.toThrow();
  });
  it("renders the four personnel documents as prose, with separate signature lines and supplied fields", async () => {
    const fields = { name: "Тест Працівник", nameAccusative: "Теста Працівника", nameGenitive: "Теста Працівника", nameShortGenitive: "Працівника Т.", nameShort: "Т. Працівник", position: "Кухар", positionGenitive: "кухаря", employer: "Тест ТОВ", occupationCode: "5120", startDate: "2026-12-22", endDate: "2026-12-30", date: "2026-12-21", number: "5-К", reason: "за власним бажанням", legalBasis: "ст. 38 КЗпП", unusedLeaveDays: "5", leaveFrom: "2026-01-01", leaveTo: "2026-12-30", attachment5: "Документ 5", basisDate: "2026-12-21", registeredAddress: "Тестова адреса" };
    for (const [id, expected] of [
      ["hiring-order", ["НАКАЗ № 5-К", "прийняти на посаду кухаря", "5120", "22.12.2026", "ознайомлений(на)"]],
      ["dismissal-order", ["НАКАЗ № 5-К", "Звільнити Теста Працівника", "5 календарних днів", "ст. 38 КЗпП", "30.12.2026"]],
      ["hiring-application", ["ЗАЯВА", "Прошу прийняти", "Документ 5", "Тестова адреса", "Підпис"]],
      ["dismissal-application", ["ЗАЯВА", "Прошу звільнити", "за власним бажанням", "Підпис"]],
    ] as const) {
      const archive = await JSZip.loadAsync(await makeHrDocx(id, fields));
      const xml = await archive.file("word/document.xml")!.async("string");
      for (const value of expected) expect(xml).toContain(value);
      expect(xml).toContain("Не підписаний документ");
    }
  });
  it("keeps workplace separate from department and permits unassigned cards", () => {
    const b = { id: "card", name: "Example", position: "", department: "Existing note" };
    expect(hrWorkplace(b)).toBe("");
    expect(hrWorkplace({ ...b, is_accounting: true })).toBe("accounting");
    expect(hrWorkplace({ ...b, restaurant_id: "test-restaurant" })).toBe("test-restaurant");
    expect(hrCommand.safeParse({ action: "create", name: "Example", position: "", department: "", workplace: "accounting" }).success).toBe(true);
    expect(hrCommand.safeParse({ action: "create", name: "Example", position: "", department: "", workplace: "invented" }).success).toBe(false);
  });
  it("requires explicit confirmation on the targeted card action", () => {
    const card = "87efe26c-9f98-4657-9b1e-89ba82463dc5";
    expect(hrCommand.safeParse({ action: "deleteCard", card, confirmed: true }).success).toBe(true);
    expect(hrCommand.safeParse({ action: "deleteCard", card, confirmed: false }).success).toBe(false);
    expect(hrCommand.safeParse({ action: "deleteCard", card }).success).toBe(false);
  });
});
