import Decimal from "decimal.js";
import { comparableUnit } from "./procurement-supplier-analysis";
import { invoiceLineProfitCode } from "./invoice-profit-code";
import { parseDecimal } from "./money";

export type RequestLine={purchaseMethod?:"online"|"cash"|"either"|"unknown";catalogId:string;row:number;category:string;supplierId:string|null;supplierName:string;profitCode:string;name:string;unit:string;quantity:string};
export type ProcurementRequest={order_date:string;ordered_at:string;ordered_by:string;lines:RequestLine[]};
export type ReceiptObservation={
 id:string;invoice_id:string;profit_code:string|null;profit_code_set:boolean;products:{profit_code:string|null}|null;
 quantity:string|number|null;unit:string;
 invoices:{supplier_id:string|null;invoice_date:string;created_at:string;status:string;math_issues:unknown};
};
export type ReceiptProgress={ordered:string;received:string;remaining:string;state:"received"|"missing"|"unmatched";};
export type RequestProgress=Record<string,ReceiptProgress>;
export const receiptLineKey=(catalogId:string,row:number)=>catalogId+":"+row;
const key=(supplier:string,code:string,unit:string)=>JSON.stringify([supplier,code,unit]);
const timestamp=(s:string)=>Date.parse(s);

/** Allocate every confirmed receipt at most once to the earliest eligible outstanding request.
 * The restaurant is scoped by the server query. Never infer codes, suppliers or unit conversions.
 */
export function receiptProgress(requests:ProcurementRequest[],receipts:ReceiptObservation[],selectedDay:string):RequestProgress {
 const result:RequestProgress={};
 type Demand={line:RequestLine;request:ProcurementRequest;qty:Decimal;received:Decimal;match:string|null};
 const demands:Demand[]=[];
 const orderedRequests=[...requests].sort((a,b)=>timestamp(a.ordered_at)-timestamp(b.ordered_at)||a.order_date.localeCompare(b.order_date));
 for(const request of orderedRequests)for(const line of request.lines){
  const qty=parseDecimal(line.quantity);if(!qty?.gt(0))continue;
  const unit=comparableUnit(line.unit),code=line.profitCode.trim();
  demands.push({line,request,qty,received:new Decimal(0),match:line.supplierId&&code&&unit?key(line.supplierId,code,unit):null});
 }
 const byKey=new Map<string,Demand[]>();
 for(const d of demands)if(d.match){if(!byKey.has(d.match))byKey.set(d.match,[]);byKey.get(d.match)!.push(d);}
 const seen=new Set<string>();
 const sorted=[...receipts].sort((a,b)=>timestamp(a.invoices?.created_at)-timestamp(b.invoices?.created_at)||a.id.localeCompare(b.id));
 for(const receipt of sorted){
  if(seen.has(receipt.id))continue;seen.add(receipt.id);
  const inv=receipt.invoices,code=invoiceLineProfitCode(receipt),unit=comparableUnit(receipt.unit);
  let qty=parseDecimal(receipt.quantity);
  if(!inv||inv.status!=="confirmed"||!inv.supplier_id||!code||!unit||!qty?.gt(0)||
    !Array.isArray(inv.math_issues)||inv.math_issues.length||!Number.isFinite(timestamp(inv.created_at)))continue;
  for(const d of byKey.get(key(inv.supplier_id,code,unit))??[]){
   // Ignore goods recorded before the order, even if the invoice was confirmed afterward.
   if(inv.invoice_date<d.request.order_date||timestamp(inv.created_at)<timestamp(d.request.ordered_at)||!qty.gt(0))continue;
   const remaining=d.qty.minus(d.received);
   if(!remaining.gt(0))continue;
   const used=Decimal.min(qty,remaining);d.received=d.received.plus(used);qty=qty.minus(used);
  }
 }
 for(const d of demands.filter(x=>x.request.order_date===selectedDay)){
  const remaining=d.qty.minus(d.received);
  result[receiptLineKey(d.line.catalogId,d.line.row)]={ordered:d.qty.toFixed(),received:d.received.toFixed(),remaining:remaining.toFixed(),
   state:!d.match?"unmatched":remaining.isZero()?"received":"missing"};
 }
 return result;
}
