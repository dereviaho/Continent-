import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { HR_FORMS } from "@/lib/hr-preview";
import { makeHrXlsx } from "@/lib/hr-xlsx.server";

describe("Excel export of a saved HR form", () => {
  it("keeps every form field and preserves strings, leading zeros and literal formula-looking values", async () => {
    for (const form of HR_FORMS) {
      const wb = new ExcelJS.Workbook();
      const maliciousLooking = '=HYPERLINK("https://example.invalid","Зразок")';
      const fields = { name: maliciousLooking, tax: "00123", address: "Так\nДва рядки" };
      const bytes = await makeHrXlsx(form.id, fields);
      await wb.xlsx.load(bytes as unknown as Parameters<typeof wb.xlsx.load>[0]);
      const s = wb.worksheets[0];
      expect(s.getCell("A1").value).toBe(form.title);
      expect(s.rowCount).toBe(form.fields.length + 4);
      form.fields.forEach(([key, label], i) => {
        const row = s.getRow(i + 5);
        expect(row.getCell(1).value).toBe(label);
        expect(row.getCell(2).value).toBe(fields[key as keyof typeof fields] ?? "");
        expect(row.getCell(2).type).toBe(ExcelJS.ValueType.String);
      });
    }
  });
});
