import Decimal from "decimal.js";
import { invoiceLineProfitCode } from "./invoice-profit-code";
import { parseDecimal } from "./money";
import { comparableUnit, packKey, grossLine, analysisKey, type PurchaseObservation } from "./procurement-supplier-analysis";
import type { ProcurementGroup } from "./procurement";

/** Price from the latest confirmed comparable delivery by this supplier and restaurant.
 * No price is invented, nor is an unrelated supplier's price substituted. */
export function priceProcurement(groups:ProcurementGroup[],observations:PurchaseObservation[],restaurant:string):ProcurementGroup[] {
 const byKey=new Map<string,PurchaseObservation[]>();
 for(const line of observations){
  const code=invoiceLineProfitCode(line),unit=comparableUnit(line.unit),supplier=line.invoices?.supplier_id;
  if(!code||!unit||!supplier||line.invoices.status!=="confirmed")continue;
  const key=JSON.stringify([supplier,code,unit]);
  byKey.set(key,[...(byKey.get(key)??[]),line]);
 }
 return groups.map(g=>({...g,items:g.items.map(item=>{
  const key=analysisKey(item);
  const result={...item,restaurant};
  if(!key||!g.supplierId)return result;
  const [code,unit]=JSON.parse(key) as [string,string];
  const history=byKey.get(JSON.stringify([g.supplierId,code,unit]))??[];
  if(!history.length)return result;
  // Competing packaging options cannot be equated without a confirmed capacity.
  const packs=new Set(history.map(x=>packKey(x,unit)));
  if(packs.size!==1||packs.has(null))return result;
  const sorted=[...history].sort((a,b)=>b.invoices.invoice_date.localeCompare(a.invoices.invoice_date)||(b.invoices.confirmed_at??"").localeCompare(a.invoices.confirmed_at??""));
  const latest=sorted[0];
  const latestLines=sorted.filter(x=>x.invoice_id===latest.invoice_id);
  // On an exact date/time tie with different invoices, avoid picking an arbitrary price.
  if(sorted.some(x=>x.invoice_id!==latest.invoice_id&&x.invoices.invoice_date===latest.invoices.invoice_date&&(x.invoices.confirmed_at??"")===(latest.invoices.confirmed_at??"")))return result;
  let total=new Decimal(0),qty=new Decimal(0);
  for(const l of latestLines){
   const cost=grossLine(l),q=parseDecimal(l.quantity);
   if(!cost||!q?.gt(0))return result;
   total=total.plus(cost);qty=qty.plus(q);
  }
  const price=total.div(qty).toDecimalPlaces(4);
  return {...result,lastPrice:price.toFixed(4),lastPriceDate:latest.invoices.invoice_date,estimatedTotal:price.times(item.quantity).toFixed(2)};
 })}));
}
export function consolidateProcurement(lists:ProcurementGroup[][]):ProcurementGroup[]{
 const groups=new Map<string,ProcurementGroup>();
 for(const list of lists)for(const g of list){
  const key=g.supplierId?"id:"+g.supplierId:"name:"+g.supplier.trim().toLocaleLowerCase("uk").replace(/\s+/g," ");
  const existing=groups.get(key);
  if(existing)existing.items.push(...g.items);
  else groups.set(key,{...g,items:[...g.items]});
 }
 return [...groups.values()].sort((a,b)=>a.supplier.localeCompare(b.supplier,"uk"));
}
export function procurementTotal(groups:ProcurementGroup[]){
 let total=new Decimal(0),missing=0;
 for(const group of groups)for(const item of group.items){
  if(item.estimatedTotal===undefined)missing++;
  else total=total.plus(item.estimatedTotal);
 }
 return {total:total.toFixed(2),missing};
}
