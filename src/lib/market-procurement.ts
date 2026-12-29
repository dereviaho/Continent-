import {z} from "zod";
import Decimal from "decimal.js";
import type {RequestLine} from "./procurement-receipts";
import {validInvoiceExportDay} from "./invoice-export-date";
const number=z.string().trim().transform(x=>x.replace(",",".")).pipe(z.string().regex(/^\d{1,9}(\.\d{1,4})?$/));
export const marketInput=z.object({restaurantId:z.string().uuid(),orderDate:z.string().refine(validInvoiceExportDay),catalogId:z.string().uuid(),row:z.coerce.number().int().positive(),quantity:number.refine(x=>new Decimal(x).gt(0)),price:number,version:z.coerce.number().int().nonnegative()}).strict();
export type MarketActual={organization_id:string;restaurant_id:string;order_date:string;catalog_id:string;row_number:number;product_name:string;profit_code:string;unit:string;quantity:string|number;unit_price:string|number;amount:string|number;photo_path:string|null;version:number;purchased_at:string;updated_at:string};
export type MarketRow={restaurantId:string;restaurant:string;orderDate:string;line:RequestLine;actual:MarketActual|null;photoUrl:string|null;previous:{date:string;price:string;restaurant:string}|null};
export const marketKey=(restaurant:string,catalog:string,row:number)=>[restaurant,catalog,row].join(":");
export function marketLineKey(line:{profitCode:string;name:string;unit:string}){
 const normalize=(x:string)=>x.trim().toLocaleLowerCase("uk").replace(/\s+/g," ");
 return JSON.stringify([line.profitCode.trim()||"name:"+normalize(line.name),normalize(line.unit)]);
}
export function priorMarketPrice(line:RequestLine,history:MarketActual[],day:string){
 const key=marketLineKey(line);
 return [...history].filter(x=>x.order_date<day&&marketLineKey({profitCode:x.profit_code,name:x.product_name,unit:x.unit})===key)
  .sort((a,b)=>b.purchased_at.localeCompare(a.purchased_at)||b.updated_at.localeCompare(a.updated_at))[0]??null;
}
export function marketAmount(q:string,p:string){
 try{const qty=new Decimal(q.replace(",",".")),price=new Decimal(p.replace(",","."));if(qty.gt(0)&&price.gte(0)&&qty.isFinite()&&price.isFinite())return qty.times(price).toFixed(2);}catch{}
 return null;
}
