import { z } from "zod";
import { validInvoiceExportDay } from "./invoice-export-date";

export interface ProcurementRow { row:number; supplier:string; profitCode:string; name:string; averageWeight:string; kg:string; unit:string }
export interface ProcurementCatalog { id:string; position:number; title:string; rows:ProcurementRow[] }
export type Entry = Partial<Record<"quantity"|"balance"|"consumption"|"note"|"customName",string>>;
export type Entries = Record<string,Entry>;
export interface ProcurementOrder { catalog_id:string; entries:Entries; version:number }
const decimal = z.string().trim().transform(s=>s.replace(",",".")).pipe(z.string().regex(/^\d{1,9}(\.\d{1,4})?$/));
const entrySchema=z.object({
  quantity:decimal.optional(),balance:decimal.optional(),consumption:decimal.optional(),
  note:z.string().max(1000).optional(),customName:z.string().trim().max(1000).optional()
}).strict();
export const procurementInput=z.object({
 restaurantId:z.string().uuid(),catalogId:z.string().uuid(),day:z.string().refine(validInvoiceExportDay),
 version:z.number().int().positive().nullable(),
 entries:z.record(z.string().regex(/^\d{1,5}$/),entrySchema)
}).strict();
export function cleanEntries(entries:Entries):Entries {
 return Object.fromEntries(Object.entries(entries).flatMap(([id,e])=>{
  const values=Object.fromEntries(Object.entries(e).filter(([,v])=>v!==undefined&&v.trim()!=="").map(([k,v])=>[k,v.trim()]));
  return Object.keys(values).length?[[id,values]]:[];
 }));
}
export function validateEntries(rows:ProcurementRow[],entries:Entries) {
 const map=new Map(rows.map(r=>[String(r.row),r]));
 return Object.entries(entries).every(([id,e])=>{
  const row=map.get(id);
  return row&&(!row.name||!e.customName)&&(!(Number(e.quantity)>0)||!!(row.name.trim()||e.customName?.trim()));
 });
}
export interface OrderedRow extends ProcurementRow { quantity:string; note:string; category:string }
export function groupProcurement(catalogs:ProcurementCatalog[],orders:ProcurementOrder[]) {
 const byCatalog=new Map(orders.map(o=>[o.catalog_id,o.entries]));
 const groups=new Map<string,{supplier:string;items:OrderedRow[]}>();
 for(const cat of catalogs) for(const r of cat.rows) {
  const e=byCatalog.get(cat.id)?.[String(r.row)];
  if(!e?.quantity||!Number.isFinite(Number(e.quantity))||Number(e.quantity)<=0)continue;
  const supplier=r.supplier.trim()||"Не вказано";
  const key=supplier.toLocaleLowerCase("uk").replace(/\s+/g," ");
  if(!groups.has(key))groups.set(key,{supplier,items:[]});
  groups.get(key)!.items.push({...r,name:r.name.trim()||e.customName||"—",quantity:e.quantity,note:e.note||"",category:cat.title});
 }
 return Array.from(groups.values()).sort((a,b)=>a.supplier.localeCompare(b.supplier,"uk"));
}
