import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { HR_FORMS } from "@/lib/hr-preview";
import { hrAttachmentInput, hrFieldsValid } from "@/lib/hr-documents";
import { HR_JOB_FORM, HR_JOB_ROLES, renderJobParagraphs } from "@/lib/hr-job-instruction";
import { makeHrDocx } from "@/lib/hr-docx.server";
import { makeHrXlsx } from "@/lib/hr-xlsx.server";

describe("one job instruction with separate role-specific texts", () => {
  it("exposes one form with twelve choices, and restricts saved roles and photos", () => {
    expect(HR_FORMS.filter(({ id }) => id === HR_JOB_FORM)).toHaveLength(1);
    expect(new Set(HR_JOB_ROLES.map(([key]) => key)).size).toBe(12);
    for (const [jobRole] of HR_JOB_ROLES) expect(hrFieldsValid(HR_JOB_FORM, { jobRole, name: "Зразок" })).toBe(true);
    expect(hrFieldsValid(HR_JOB_FORM, { jobRole: "invented" })).toBe(false);
    expect(hrFieldsValid(HR_JOB_FORM, { name: "Зразок" })).toBe(false);
    expect(hrAttachmentInput.safeParse({ document_key: HR_JOB_FORM, title: "Сторінка 1" }).success).toBe(true);
  });

  it("renders selected source text with employee details in both exported formats", async () => {
    const template = { role_key: "cook", title: "Кухар", paragraphs: ["І. Загальні положення", "Робота в {{employer}}", "Текст лише для кухаря"] };
    const fields = { name: "Тест Працівник", employer: "Тестове підприємство", jobRole: "cook" };
    expect(renderJobParagraphs(template, fields)[1]).toBe("Робота в Тестове підприємство");
    const zip = await JSZip.loadAsync(await makeHrDocx(HR_JOB_FORM, fields, template));
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain("Текст лише для кухаря");
    expect(xml).toContain("Тест Працівник");
    expect(xml).not.toContain("{{employer}}");
    const wb = new ExcelJS.Workbook();
    const bytes = await makeHrXlsx(HR_JOB_FORM, fields, template);
    await wb.xlsx.load(bytes as unknown as Parameters<typeof wb.xlsx.load>[0]);
    expect(wb.worksheets[0].getColumn(1).values).toContain("Текст лише для кухаря");
  });
});
