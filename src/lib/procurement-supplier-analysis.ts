import Decimal from "decimal.js";
import { parseDecimal } from "./money";
import { invoiceLineProfitCode } from "./invoice-profit-code";
import { discountedLineTotal, hasInvoiceDiscount } from "./invoice-math";
import type { ProcurementCatalog, ProcurementRow, ProcurementSupplier } from "./procurement";

type Numeric=string|number|null;
export type PurchaseObservation={
 invoice_id:string; profit_code:string|null; profit_code_set:boolean; products:{profit_code:string|null}|null;
 quantity:Numeric; unit:string; unit_price:Numeric; line_total:Numeric; package_size:Numeric; package_unit:string|null;
 discount_amount:Numeric; discount_percent:Numeric; vat_rate:Numeric;
 invoices:{supplier_id:string|null; invoice_date:string; confirmed_at?:string|null; prices_include_vat:boolean; vat_amount:Numeric; vat_rate:Numeric; discount_amount:Numeric; discount_percent:Numeric; math_issues:unknown; currency:string; status:string};
};
export type SupplierStat={supplierId:string; avgPrice:string; quantity:string; invoices:number; latestDate:string; unit:string; pack:string;};
export type SupplierAnalysis=Record<string,SupplierStat[]>;
const aliases:Record<string,string>={
 "кг":"кг","kg":"кг","кілограм":"кг","килограмм":"кг","л":"л","литр":"л","літр":"л","l":"л",
 "шт":"шт","штука":"шт","шт.":"шт","штук":"шт",
 "пач":"пачка","пачка":"пачка","пач.":"пачка","пак":"пакет","пакет":"пакет","уп":"упак","упак":"упак","упаковка":"упак",
 "бан":"банка","банка":"банка","бут":"пляшка","пл":"пляшка","бутылка":"пляшка","бутилка":"пляшка","пляшки":"пляшка","пляшка":"пляшка",
 "ящ":"ящик","ящик":"ящик","мешок":"мішок","мішок":"мішок","ведро":"відро","відро":"відро","балон":"балон"
};
export const comparableUnit=(unit:string)=>aliases[unit.trim().toLowerCase()]??null;
export function analysisKey(row:Pick<ProcurementRow,"profitCode"|"unit">){
 const code=row.profitCode.trim(),unit=comparableUnit(row.unit);
 return code&&unit?JSON.stringify([code,unit]):null;
}
export function packKey(line:PurchaseObservation,unit:string):string|null{
 if(unit==="кг"||unit==="л")return "";
 const amount=parseDecimal(line.package_size),raw=line.package_unit?.trim().toLowerCase();
 if(!amount||!amount.gt(0)||!raw)return unit==="шт"&&!amount&&!raw?"":null;
 if(raw==="кг"||raw==="kg")return amount.toFixed()+" кг";
 if(raw==="г"||raw==="g")return amount.div(1000).toFixed()+" кг";
 if(raw==="л"||raw==="l")return amount.toFixed()+" л";
 if(raw==="мл"||raw==="ml")return amount.div(1000).toFixed()+" л";
 return null;
}
function nonzero(v:Numeric){const d=parseDecimal(v);return v!==null&&(!d||!d.isZero());}
export function grossLine(line:PurchaseObservation):Decimal|null {
 const inv=line.invoices;
 if(!inv||inv.status!=="confirmed"||inv.currency.trim()!=="UAH"||!Array.isArray(inv.math_issues)||inv.math_issues.length||
   nonzero(inv.discount_amount)||nonzero(inv.discount_percent))return null;
 const q=parseDecimal(line.quantity),p=parseDecimal(line.unit_price),total=parseDecimal(line.line_total);
 if(!q?.gt(0)||!p?.gt(0)||!total?.gt(0))return null;
 const expected=hasInvoiceDiscount(line)?parseDecimal(discountedLineTotal(line)):q.times(p);
 if(!expected||expected.minus(total).abs().gt(Decimal.max("0.05",total.times("0.001"))))return null;
 if(inv.prices_include_vat)return total;
 const vat=parseDecimal(inv.vat_amount);
 if(vat?.isZero())return total;
 if(!vat?.gt(0))return null;
 const rate=parseDecimal(line.vat_rate??inv.vat_rate);
 if(!rate||rate.lt(0)||rate.gt(100))return null;
 return total.times(rate.div(100).plus(1));
}

/** Only same Profit code and billed unit, matched package sizes, and verified gross prices.
 * Weighted mean is historical, not a quote; ties prefer more purchased volume. */
export function analyzeProcurementSuppliers(catalogs:ProcurementCatalog[],suppliers:ProcurementSupplier[],observations:PurchaseObservation[]):SupplierAnalysis {
 const allowed=new Set(catalogs.flatMap(c=>c.rows.map(analysisKey).filter((k):k is string=>!!k)));
 const active=new Set(suppliers.filter(s=>!s.is_archived).map(s=>s.id));
 const grouped=new Map<string,Map<string,{pack:string;unit:string;bySupplier:Map<string,{qty:Decimal;cost:Decimal;invoices:Set<string>;latest:string}>}>>();
 for(const line of observations){
  const supplier=line.invoices?.supplier_id,code=invoiceLineProfitCode(line),unit=comparableUnit(line.unit);
  if(!supplier||!active.has(supplier)||!code||!unit)continue;
  const key=JSON.stringify([code,unit]);if(!allowed.has(key))continue;
  const pack=packKey(line,unit),cost=grossLine(line),qty=parseDecimal(line.quantity);
  if(pack===null||!cost||!qty?.gt(0))continue;
  if(!grouped.has(key))grouped.set(key,new Map());
  const variants=grouped.get(key)!;
  if(!variants.has(pack))variants.set(pack,{pack,unit,bySupplier:new Map()});
  const group=variants.get(pack)!;
  const stats=group.bySupplier.get(supplier)??{qty:new Decimal(0),cost:new Decimal(0),invoices:new Set<string>(),latest:""};
  stats.qty=stats.qty.plus(qty);stats.cost=stats.cost.plus(cost);stats.invoices.add(line.invoice_id);
  if(line.invoices.invoice_date>stats.latest)stats.latest=line.invoices.invoice_date;
  group.bySupplier.set(supplier,stats);
 }
 const result:SupplierAnalysis={};
 for(const [key,variants] of grouped){
  // Different pack sizes are not interchangeable, even when a Profit code was reused.
  if(variants.size!==1)continue;
  const g=Array.from(variants.values())[0];
  result[key]=Array.from(g.bySupplier.entries()).map(([supplierId,s])=>({supplierId,avgPrice:s.cost.div(s.qty).toFixed(4),quantity:s.qty.toFixed(),invoices:s.invoices.size,latestDate:s.latest,unit:g.unit,pack:g.pack}))
   .sort((a,b)=>new Decimal(a.avgPrice).cmp(b.avgPrice)||new Decimal(b.quantity).cmp(a.quantity)||a.supplierId.localeCompare(b.supplierId));
 }
 return result;
}
