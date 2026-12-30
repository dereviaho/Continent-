import {expect,it} from "vitest";
import {collectionPdf,collectionPdfDefinition} from "@/lib/collection-pdf";
import type {CollectionReport} from "@/lib/cash-collection";
import type { ContentTable } from "pdfmake/interfaces";
const restaurants=[{id:"a",name:"Happy Grill"},{id:"b",name:"Колиба"}];
const report:CollectionReport={restaurant_id:"a",report_date:"2026-12-28",amounts:{turnover:"100",service:"10",taxi:"5",expenses:"2",collected:"999",cash_handed_over:"80",extra_expense_1:"7"},note:"Примітка звіту",expense_comments:{extra_expense_1:"Транспорт"},banquet_prepayments:[{amount:"25",banquetDate:"2027-01-02",note:"Зал 1"}],version:1,updated_at:"2026-12-28"};
it("creates a row-wise PDF with real reports, blanks, calculated totals, and banquet details",async()=>{
  const def=collectionPdfDefinition(restaurants,[report]);
  expect(def.pageSize).toBe("A4");
  expect(def.pageOrientation).toBe("landscape");
  const table=(def.content as ContentTable[])[1].table.body;
  expect(table[0]).toEqual([expect.objectContaining({text:"Стаття"}),expect.objectContaining({text:"Happy Grill"}),expect.objectContaining({text:"Колиба"})]);
  const find=(label:string)=>table.filter(row=>(row[0] as {text:string}).text===label);
  const labels=table.map(row=>(row[0] as {text:string}).text);
  expect(labels.filter(label=>label.startsWith("Блок "))).toHaveLength(5);
  expect(find("Виторг за мінусом банкетів")[0][1]).toMatchObject({text:"75,00"});
  expect(labels).not.toContain("Витрати");
  expect(labels.indexOf("Міні бар")).toBeLessThan(labels.indexOf("К/к ТОВ"));
  expect(labels.indexOf("Передоплата за банкет на майбутні місяці")).toBeLessThan(labels.lastIndexOf("Всього"));

  expect(find("Всього").map(row=>(row[1] as {text:string}).text)).toEqual(["65,00","53,00"]);
  expect(labels[labels.indexOf("Всього витрати блоку 4")+1]).toBe("Блок 6 · Підсумки");
  expect(find("Всього витрати блоку 4")[0][1]).toMatchObject({text:"12,00"});
  expect(find("Итого")[0]).toEqual([expect.objectContaining({text:"Итого"}),expect.objectContaining({text:"53,00"}),expect.objectContaining({text:""})]);
  expect(find("Здана готівка в інкасацію")[0][1]).toMatchObject({text:"80,00"});
  expect(find("Додаткова витрата 1")[0][1]).toMatchObject({text:"7,00 · Транспорт"});
  expect(find("Дата банкету / Примітка")[0][1]).toMatchObject({text:"02.01.2027\nЗал 1"});
  expect(find("Примітка")[0][1]).toMatchObject({text:"Примітка звіту"});
  const bytes=await collectionPdf(restaurants,[report]);expect(bytes.subarray(0,5).toString()).toBe("%PDF-");
  expect(report.amounts.collected).toBe("999");
  expect(collectionPdfDefinition([restaurants[0]],[report]).pageOrientation).toBe("portrait");
});

it("exports precisely the canteen row order, counter and net total",async()=>{
 const canteen={id:"c",name:"Їдальня №1"};
 const saved:CollectionReport={...report,restaurant_id:"c",note:"",banquet_prepayments:[],amounts:{turnover:"1000",canteen_cash_1:"500",canteen_cash_2:"100",canteen_card_1:"200",canteen_card_2:"50",used_oil:"60",vlad_office:"20",glovo:"10",bolt:"5",canteen_kitchen_morning:"123",canteen_kitchen_evening:"140",canteen_corridor_morning:"150",canteen_corridor_evening:"200",canteen_purchase_kitchen:"10",canteen_purchase_ve:"20",canteen_freelance_staff:"30",canteen_stationery:"40",canteen_cartridge_refill:"50",canteen_household_purchase:"60"}};
 const def=collectionPdfDefinition([canteen],[saved]);
 const table=(def.content as ContentTable[])[1].table.body;
 expect(table.slice(1).map(row=>(row[0] as {text:string}).text)).toEqual(["Выторг","Наличные касса 1","Наличные касса 2","К/К касса 1","К/К касса 2","Масло","Влад офіс","Глово Б/н","Болт Б/н","закупка кухня","закупка В.Є.","фриланс персонал","канцтовары","заправка картриджа","закупка хозтовары","Утро счётчик кухня","Вечер счётчик кухня","Утро счётчик коридор","Вечер счётчик коридор","Всього"]);
 expect(table[1][1]).toMatchObject({text:"945,00"});
 expect(table.at(-1)?.[1]).toMatchObject({text:"450,00"});
 expect(table.slice(-5,-1).map(row=>(row[1] as {text:string}).text)).toEqual(["123,00","140,00","150,00","200,00"]);
 const bytes=await collectionPdf([canteen],[saved]);expect(bytes.subarray(0,5).toString()).toBe("%PDF-");
});
