import ExcelJS from "exceljs";
import { HR_JOB_FORM, renderJobParagraphs, type HrJobTemplate } from "./hr-job-instruction";
import { HR_FORMS } from "./hr-preview";

export async function makeHrXlsx(formKey: string, fields: Record<string, unknown> | null, jobTemplate?: HrJobTemplate): Promise<Buffer> {
  const form = HR_FORMS.find(({ id }) => id === formKey);
  if (!form) throw new Error("unknown form");
  const wb = new ExcelJS.Workbook();
  wb.creator = "CONTINENT CONTROL";
  const sheet = wb.addWorksheet("Документ", {
    views: [{ state: "frozen", ySplit: 4, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" },
  });
  sheet.getColumn(1).width = 42;
  sheet.getColumn(2).width = 58;
  sheet.getColumn(2).numFmt = "@";
  sheet.mergeCells("A1:B1");
  sheet.getCell("A1").value = form.title;
  sheet.getCell("A1").font = { name: "Arial", bold: true, size: 14, color: { argb: "FF24272B" } };
  sheet.getCell("A1").alignment = { wrapText: true, vertical: "middle" };
  sheet.getRow(1).height = 30;
  sheet.mergeCells("A2:B2");
  sheet.getCell("A2").value = fields ? "Робоча чернетка. Не підписаний документ." : "Порожня робоча форма. Не оригінал бланка.";
  sheet.getCell("A2").font = { name: "Arial", italic: true, size: 10, color: { argb: "FF595D63" } };
  sheet.getRow(2).height = 19;
  const header = sheet.getRow(4);
  header.values = ["Поле", "Значення"];
  header.height = 24;
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF24272B" } };
    cell.font = { name: "Arial", bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.alignment = { vertical: "middle" };
  });
  for (const [key, label] of form.fields) {
    const raw = fields?.[key];
    const value = key === "jobRole" && jobTemplate ? jobTemplate.title : typeof raw === "string" ? raw : "";
    const row = sheet.addRow([label, value]);
    const valueLines = value.split(/\r\n|\r|\n/).reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 52)), 0);
    row.height = Math.min(389, Math.max(23, 14 * Math.max(valueLines, Math.ceil(label.length / 37)) + 8));
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      cell.alignment = { wrapText: true, vertical: "top" };
      cell.font = { name: "Arial", size: 10, bold: column === 1, color: { argb: "FF24272B" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: row.number % 2 ? "FFF2F4F6" : "FFFFFFFF" } };
    });
  }
  if (formKey === HR_JOB_FORM && jobTemplate) {
    for (const paragraph of renderJobParagraphs(jobTemplate, fields)) {
      const row = sheet.addRow([paragraph]);
      sheet.mergeCells(`A${row.number}:B${row.number}`);
      row.getCell(1).alignment = { wrapText: true, vertical: "top" };
      row.getCell(1).font = { name: "Arial", size: 11, bold: /^[IІVX]+\./.test(paragraph) };
      row.height = Math.min(389, Math.max(20, Math.ceil(paragraph.length / 95) * 16 + 8));
    }
    const signature = sheet.addRow(["З інструкцією ознайомлений(а): ______________________", "Підпис: __________"]);
    signature.height = 30;
  }
  sheet.pageSetup.printArea = `A1:B${sheet.rowCount}`;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
