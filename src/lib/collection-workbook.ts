import ExcelJS from "exceljs";
import Decimal from "decimal.js";
import { collectionRowsFor, collectionBlockIndex, isCommentedCollectionRow, banquetKind, BANQUET_KINDS, BANQUET_LABELS, amountSchema, collectionRowAppliesTo, collectionAmountsForDisplay, collectionCell, isCanteenCollection, isAccountingCollection, type CollectionReport } from "./cash-collection";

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
    const allRows = collectionRowsFor(venues.map(r => r.name));
    const canteen = venues.every(r=>isCanteenCollection(r.name));
    const columns = allRows.flatMap<{key:string;label:string;banquet?:typeof BANQUET_KINDS[number];comment?:boolean}>(row=>{
      if(row.key==="channel_subtotal") return BANQUET_KINDS.map(kind=>({key:row.key,label:BANQUET_LABELS[kind],banquet:kind}));
      const label=row.key==="total"&&!canteen?"Всього (нижній підсумок)":collectionCell(row);
      return [{key:row.key,label},...(isCommentedCollectionRow(row.key)?[{key:row.key,label:row.label+" · Коментар",comment:true}]:[])];
    });
    const headings=header(sheet, ["Дата","Ресторан",...columns.map(col=>col.label),"Примітка"]);
    if(!canteen){
      const colors=["FF37474F","FF51616F","FF365F73","FF705749","FF30483E"];
      columns.forEach((col,i)=>{
        const block=collectionBlockIndex(col.key);
        if(block>=0)headings.getCell(i+3).fill={type:"pattern",pattern:"solid",fgColor:{argb:colors[block]}};
      });
    }
    sheet.getColumn(1).width = 14;
    sheet.getColumn(2).width = 26;
    columns.forEach((column,i) => {
      const col=sheet.getColumn(i+3); col.width=column.comment?32:19; if(!column.comment)col.numFmt=money;
    });
    sheet.getColumn(columns.length+3).width = 40;
    for(const report of selectedReports){
      const name=names.get(report.restaurant_id)!;
      const amounts=collectionAmountsForDisplay(report.amounts,name,report.banquet_prepayments,report.report_date);
      const line=sheet.addRow([report.report_date,name,...columns.map(col=>{
        if(!collectionRowAppliesTo(col.key,name))return null;
        if(col.comment)return report.expense_comments?.[col.key]||null;
        if(col.banquet){
          const entries=(report.banquet_prepayments??[]).filter(entry=>banquetKind(entry,report.report_date)===col.banquet);
          if(!entries.length)return null;
          let sum=new Decimal(0);
          for(const entry of entries){const p=amountSchema.safeParse(entry.amount);if(!p.success)return null;sum=sum.plus(p.data);}
          return sum.toNumber();
        }
        const value=amounts[col.key];
        return value===undefined||value.trim()===""?null:Number(value);
      }),report.note||null]);
      line.getCell(columns.length+3).alignment={wrapText:true};
      columns.forEach((col,i)=>{if(col.comment)line.getCell(i+3).alignment={wrapText:true};if(["total","turnover_subtotal","turnover_without_banquets","block4_subtotal"].includes(col.key))line.getCell(i+3).font={bold:true};});
    }
    sheet.autoFilter={from:{row:1,column:1},to:{row:sheet.rowCount,column:columns.length+3}};
  }

  if (restaurants.length > 1) reportSheet("Усі звіти",restaurants,scoped);
  for (const restaurant of restaurants) {
    reportSheet(restaurant.name,[restaurant],scoped.filter(r => r.restaurant_id === restaurant.id));
  }
  if (restaurants.every(r=>isCanteenCollection(r.name)||isAccountingCollection(r.name))) return book;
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
