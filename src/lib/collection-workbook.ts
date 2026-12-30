import ExcelJS from "exceljs";
import { collectionRowsFor, collectionBlockIndex, isExtraExpense, banquetKind, BANQUET_LABELS, collectionRowAppliesTo, collectionAmountsForDisplay, collectionCell, isCanteenCollection, type CollectionReport } from "./cash-collection";

type Restaurant = { id: string; name: string };
const money = "#,##0.00";

function sheetName(book: ExcelJS.Workbook, name: string) {
  const base = name.replace(/[\\/:?*\[\]]/g, " ").replace(/^'+|'+$/g, "").trim() || "Ресторан";
  let result = base.slice(0, 31);
  for (let i = 2; book.worksheets.some(s => s.name.toLowerCase() === result.toLowerCase()); i++) {
    const suffix = " " + i;
    result = base.slice(0, 31 - suffix.length) + suffix;
  }
  return result;
}

function header(sheet: ExcelJS.Worksheet, values: string[]) {
  const row = sheet.addRow(values);
  row.height = 34;
  row.eachCell(cell => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF263238" } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
  return row;
}

/** Every saved report is kept as one row, with blanks distinct from entered zero.
 * Calculated fields use the same formula as the report form and daily export.
 */
export function collectionPeriodWorkbook(restaurants: Restaurant[], reports: CollectionReport[]) {
  const book = new ExcelJS.Workbook();
  const names = new Map(restaurants.map(r => [r.id, r.name]));
  const scoped = reports.filter(r => names.has(r.restaurant_id)).sort((a,b) =>
    a.report_date.localeCompare(b.report_date) || names.get(a.restaurant_id)!.localeCompare(names.get(b.restaurant_id)!) ||
    a.restaurant_id.localeCompare(b.restaurant_id));

  function reportSheet(title: string, venues: Restaurant[], selectedReports: CollectionReport[]) {
    const sheet = book.addWorksheet(sheetName(book,title), { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
    const rows = collectionRowsFor(venues.map(r => r.name)).filter(row=>row.key!=="channel_subtotal").flatMap(row=>[{...row,comment:false},...(isExtraExpense(row.key)?[{...row,comment:true}]:[])]);
    const labels = rows.map(row => row.comment?row.label+" · Коментар":row.key === "total" && !venues.every(r=>isCanteenCollection(r.name)) ? "Всього (нижній підсумок)" : collectionCell(row));
    const headings=header(sheet, ["Дата","Ресторан",...labels,"Примітка"]);
    if(!venues.every(r=>isCanteenCollection(r.name))){
      const colors=["FF37474F","FF51616F","FF365F73","FF705749","FF58566E","FF30483E"];
      rows.forEach((row,i)=>{
        const block=collectionBlockIndex(row.key);
        if(block>=0)headings.getCell(i+3).fill={type:"pattern",pattern:"solid",fgColor:{argb:colors[block]}};
      });
    }
    sheet.getColumn(1).width = 14;
    sheet.getColumn(2).width = 26;
    rows.forEach((_,i) => {
      const col = sheet.getColumn(i+3); col.width = rows[i].comment?32:19; if(!rows[i].comment)col.numFmt = money;

    });
    sheet.getColumn(rows.length+3).width = 40;
    for (const report of selectedReports) {
      const name = names.get(report.restaurant_id)!;
      const amounts = collectionAmountsForDisplay(report.amounts,name);
      const line = sheet.addRow([report.report_date,name,...rows.map(row => {
        if(row.comment)return collectionRowAppliesTo(row.key,name)?report.expense_comments?.[row.key]||null:null;
        const value = collectionRowAppliesTo(row.key,name) ? amounts[row.key] : undefined;
        return value === undefined || value.trim() === "" ? null : Number(value);
      }),report.note || null]);
      line.getCell(rows.length+3).alignment = { wrapText: true };
      rows.forEach((row,i) => { if(row.comment)line.getCell(i+3).alignment={wrapText:true}; if (row.key==="total"||row.key==="turnover_subtotal"||row.key==="block4_subtotal") line.getCell(i+3).font={bold:true}; });
    }
    sheet.autoFilter = { from: {row:1,column:1}, to: {row:sheet.rowCount,column:rows.length+3} };
  }

  if (restaurants.length > 1) reportSheet("Усі звіти",restaurants,scoped);
  for (const restaurant of restaurants) {
    reportSheet(restaurant.name,[restaurant],scoped.filter(r => r.restaurant_id === restaurant.id));
  }
  if (restaurants.every(r=>isCanteenCollection(r.name))) return book;
  const banquets = book.addWorksheet(sheetName(book,"Передоплати"), { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  header(banquets,["Дата звіту","Ресторан","№","Сума","Дата банкету","Примітка","Категорія"]);
  [14,26,8,16,15,40,45].forEach((width,i) => { banquets.getColumn(i+1).width=width; });
  banquets.getColumn(4).numFmt=money;
  for (const report of scoped) {
    (report.banquet_prepayments??[]).forEach((entry,index) => {
      const line=banquets.addRow([report.report_date,names.get(report.restaurant_id),index+1,Number(entry.amount),entry.banquetDate||null,entry.note||null,BANQUET_LABELS[banquetKind(entry,report.report_date)]]);
      line.getCell(6).alignment={wrapText:true};
    });
  }
  banquets.autoFilter = { from:{row:1,column:1}, to:{row:banquets.rowCount,column:7} };
  return book;
}
