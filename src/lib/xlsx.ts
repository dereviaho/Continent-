import "server-only";
import ExcelJS from "exceljs";

export interface SheetColumn {
  header: string;
  key: string;
  width?: number;
  numFmt?: string;
  type?: "money" | "number" | "date" | "text" | "percent";
}

type DocumentField = { label: string; value: unknown; type?: SheetColumn["type"] };

export interface SheetDef {
  name: string;
  columns: SheetColumn[];
  rows: Record<string, unknown>[];
  totals?: string[]; // ключі колонок для підсумку
  document?: { details: DocumentField[]; amounts: DocumentField[] };
}

const MONEY_FMT = '#,##0.00 "грн"';

function cellValue(v: unknown, type?: SheetColumn["type"]) {
  if (v === null || v === undefined || v === "") return null;
  if (type === "money" || type === "number" || type === "percent") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  if (type === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return new Date(v.slice(0, 10) + "T00:00:00Z");
  return String(v);
}

/** Формує книгу XLSX з однією або кількома таблицями. */
export async function buildWorkbook(title: string, sheets: SheetDef[], meta: string[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "CONTINENT CONTROL";
  wb.created = new Date();
  for (const def of sheets) {
    const ws = wb.addWorksheet(def.name.slice(0, 31).replace(/[\\/?*[\]:]/g, " "));
    const lastColumn = def.columns.length;
    const titleRow = ws.addRow([title]);
    titleRow.font = { bold: true, size: 14 };
    if (def.document) ws.mergeCells(titleRow.number, 1, titleRow.number, lastColumn);
    for (const m of meta) {
      const row = ws.addRow([m]);
      row.font = { color: { argb: "FF6B7079" }, size: 10 };
      if (def.document) ws.mergeCells(row.number, 1, row.number, lastColumn);
    }
    if (def.document) {
      for (const field of def.document.details.filter((f) => f.value !== null && f.value !== undefined && f.value !== "")) {
        const row = ws.addRow([field.label]);
        ws.mergeCells(row.number, 1, row.number, 2);
        ws.mergeCells(row.number, 3, row.number, lastColumn);
        row.getCell(1).font = { bold: true };
        const value = row.getCell(3);
        value.value = cellValue(field.value, field.type);
        if (field.type === "date") value.numFmt = "dd.mm.yyyy";
        if (field.type === "percent") value.numFmt = '0.00"%"';
      }
    }
    ws.addRow([]);
    const headerRow = ws.addRow(def.columns.map((c) => c.header));
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF24272B" } };
      cell.alignment = { vertical: "middle" };
    });
    const firstDataRow = headerRow.number + 1;
    for (const r of def.rows) {
      ws.addRow(def.columns.map((c) => cellValue(r[c.key], c.type)));
    }
    def.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = c.width ?? (c.type === "money" ? 16 : c.type === "date" ? 12 : 24);
      if (c.type === "money") col.numFmt = MONEY_FMT;
      if (c.type === "date") col.numFmt = "dd.mm.yyyy";
      if (c.type === "percent") col.numFmt = '0.00"%"';
      if (c.type === "number") col.numFmt = "#,##0.###";
      if (c.numFmt) col.numFmt = c.numFmt;
    });
    if (def.totals?.length && def.rows.length) {
      const lastDataRow = firstDataRow + def.rows.length - 1;
      const totalRow = ws.addRow(def.columns.map((c, i) => {
        if (i === 0) return "Разом";
        if (!def.totals!.includes(c.key)) return null;
        const letter = ws.getColumn(i + 1).letter;
        return { formula: `SUM(${letter}${firstDataRow}:${letter}${lastDataRow})` };
      }));
      totalRow.font = { bold: true };
    }
    if (def.document) {
      for (const field of def.document.amounts) {
        const row = ws.addRow([]);
        const labelCol = lastColumn - 3;
        ws.mergeCells(row.number, labelCol, row.number, lastColumn - 1);
        row.getCell(labelCol).value = field.label;
        row.getCell(labelCol).alignment = { horizontal: "right" };
        const amount = row.getCell(lastColumn);
        amount.value = cellValue(field.value, field.type);
        amount.numFmt = field.type === "percent" ? '0.00##"%"' : "#,##0.00";
        row.font = { bold: true };
      }
      ws.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${headerRow.number}:${headerRow.number}` };
      headerRow.height = 28;
      headerRow.alignment = { wrapText: true, vertical: "middle" };
      for (let i = 0; i < def.rows.length; i++) ws.getCell(firstDataRow + i, 2).alignment = { wrapText: true, vertical: "middle" };
    } else {
      ws.views = [{ state: "frozen", ySplit: headerRow.number }];
      ws.autoFilter = { from: { row: headerRow.number, column: 1 }, to: { row: headerRow.number, column: lastColumn } };
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
