import { z } from "zod";
import { validInvoiceExportDay } from "./invoice-export-date";

export interface ProcurementRow { row:number; supplier:string; profitCode:string; name:string; averageWeight:string; kg:string; unit:string }
export interface ProcurementCatalog { id:string; position:number; title:string; rows:ProcurementRow[] }
export type Entry = Partial<Record<"quantity"|"balance"|"consumption"|"note"|"customName"|"supplierId",string>>;
export type Entries = Record<string,Entry>;
export interface ProcurementSupplier { id:string; name:string; is_archived:boolean; edrpou?:string|null; legalType?:"fop"|"tov"|null }
export interface ProcurementOrder { catalog_id:string; entries:Entries; version:number }
const decimal = z.string().trim().transform(s=>s.replace(",",".")).pipe(z.string().regex(/^\d{1,9}(\.\d{1,4})?$/));
const entrySchema=z.object({
  quantity:decimal.optional(),balance:decimal.optional(),consumption:decimal.optional(),
  note:z.string().max(1000).optional(),customName:z.string().trim().max(1000).optional(),supplierId:z.string().uuid().optional()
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
export type ProcurementIssue = {
  row: string; field: keyof Entry | null;
  reason: "invalidNumber" | "tooLong" | "requiredName" | "unexpectedName" | "unknownRow" | "invalidSupplier";
};

/** The form uses the same decimal schema and row rules as the save API.
 * Empty optional values remain valid, including untouched catalog placeholders.
 */
export function procurementEntryIssues(rows:ProcurementRow[], entries:Entries):ProcurementIssue[] {
  const map=new Map(rows.map(r=>[String(r.row),r]));
  const issues:ProcurementIssue[]=[];
  for(const [id,e] of Object.entries(entries)){
    const row=map.get(id);
    if(!row){issues.push({row:id,field:null,reason:"unknownRow"});continue;}
    for(const field of ["quantity","balance","consumption"] as const){
      const value=e[field]?.trim();
      if(value&&!decimal.safeParse(value).success)issues.push({row:id,field,reason:"invalidNumber"});
    }
    for(const field of ["note","customName"] as const){
      if((e[field]?.trim().length??0)>1000)issues.push({row:id,field,reason:"tooLong"});
    }
    if(e.supplierId?.trim()&&!z.string().uuid().safeParse(e.supplierId.trim()).success)issues.push({row:id,field:"supplierId",reason:"invalidSupplier"});
    const custom=e.customName?.trim();
    if(row.name.trim()&&custom)issues.push({row:id,field:"customName",reason:"unexpectedName"});
    const quantity=decimal.safeParse(e.quantity?.trim()??"");
    if(quantity.success&&Number(quantity.data)>0&&!row.name.trim()&&!custom){
      issues.push({row:id,field:"customName",reason:"requiredName"});
    }
  }
  return issues;
}
export function validateEntries(rows: ProcurementRow[], entries: Entries) {
  return procurementEntryIssues(rows,entries).length===0;
}
export interface OrderedRow extends ProcurementRow { quantity:string; note:string; category:string; restaurant?:string; lastPrice?:string; lastPriceDate?:string; estimatedTotal?:string }
export interface ProcurementGroup {supplier:string; supplierId?:string; legalType?:"fop"|"tov"|null; edrpou?:string|null; items:OrderedRow[]}
export function groupProcurement(catalogs:ProcurementCatalog[],orders:ProcurementOrder[],suppliers:ProcurementSupplier[] = []) {
 const directory=new Map(suppliers.map(s=>[s.id,s]));
 const normalized=(name:string)=>name.trim().toLocaleLowerCase("uk").replace(/\s+/g," ");
 const byName=new Map<string,ProcurementSupplier[]>();
 for(const supplier of suppliers){
  const key=normalized(supplier.name);
  byName.set(key,[...(byName.get(key)??[]),supplier]);
 }
 const byCatalog=new Map(orders.map(o=>[o.catalog_id,o.entries]));
 const groups=new Map<string,ProcurementGroup>();
 for(const cat of catalogs) for(const r of cat.rows) {
  const e=byCatalog.get(cat.id)?.[String(r.row)];
  if(!e?.quantity||!Number.isFinite(Number(e.quantity))||Number(e.quantity)<=0)continue;
  const matched=byName.get(normalized(r.supplier));
  const selected=e.supplierId?directory.get(e.supplierId):matched?.length===1?matched[0]:undefined;
  // A selected supplier is never silently replaced by the original template.
  if(e.supplierId&&!selected)throw new Error("Unavailable selected procurement supplier");
  const supplier=selected?.name||r.supplier.trim()||"Не вказано";
  const key=selected?"id:"+selected.id:"label:"+normalized(supplier);
  if(!groups.has(key))groups.set(key,{supplier,supplierId:selected?.id,legalType:selected?.legalType,edrpou:selected?.edrpou,items:[]});
  groups.get(key)!.items.push({...r,supplier,name:r.name.trim()||e.customName||"—",quantity:e.quantity,note:e.note||"",category:cat.title});
 }
 return Array.from(groups.values()).sort((a,b)=>a.supplier.localeCompare(b.supplier,"uk"));
}
