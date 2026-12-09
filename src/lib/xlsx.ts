import "server-only";
import ExcelJS from "exceljs";

export interface SheetColumn {
  header: string;
  key: string;
  width?: number;
  numFmt?: string;
  type?: "money" | "number" | "date" | "text" | "percent";
}

export interface SheetDef {
  name: string;
  columns: SheetColumn[];
  rows: Record<string, unknown>[];
  totals?: string[]; // ключі колонок для підсумку
}

const MONEY_FMT = '#,##0.00 "грн"';

/** Формує книгу XLSX з однією або кількома таблицями. */
export async function buildWorkbook(title: string, sheets: SheetDef[], meta: string[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "CONTINENT CONTROL";
  wb.created = new Date();
  for (const def of sheets) {
    const ws = wb.addWorksheet(def.name.slice(0, 31).replace(/[\\/?*[\]:]/g, " "));
    ws.addRow([title]).font = { bold: true, size: 14 };
    for (const m of meta) ws.addRow([m]).font = { color: { argb: "FF6B7079" }, size: 10 };
    ws.addRow([]);
    const headerRow = ws.addRow(def.columns.map((c) => c.header));
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF24272B" } };
      cell.alignment = { vertical: "middle" };
    });
    const firstDataRow = headerRow.number + 1;
    for (const r of def.rows) {
      ws.addRow(def.columns.map((c) => {
        const v = r[c.key];
        if (v === null || v === undefined || v === "") return null;
        if (c.type === "money" || c.type === "number" || c.type === "percent") {
          const n = Number(v);
          return Number.isFinite(n) ? n : null;
        }
        if (c.type === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return new Date(v.slice(0, 10) + "T00:00:00Z");
        return String(v);
      }));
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
    ws.views = [{ state: "frozen", ySplit: headerRow.number }];
    ws.autoFilter = { from: { row: headerRow.number, column: 1 }, to: { row: headerRow.number, column: def.columns.length } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
