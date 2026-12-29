import {z} from "zod";
import Decimal from "decimal.js";
import type {RequestLine} from "./procurement-receipts";
import {comparableUnit} from "./procurement-supplier-analysis";
import {validInvoiceExportDay} from "./invoice-export-date";
const number=z.string().trim().transform(x=>x.replace(",",".")).pipe(z.string().regex(/^\d{1,9}(\.\d{1,4})?$/));
export const marketInput=z.object({restaurantId:z.string().uuid(),orderDate:z.string().refine(validInvoiceExportDay),catalogId:z.string().uuid(),row:z.coerce.number().int().positive(),quantity:number.refine(x=>new Decimal(x).gt(0)),price:number,actualUnit:z.string().trim().min(1).max(40).optional(),version:z.coerce.number().int().nonnegative()}).strict();
export type MarketActual={organization_id:string;restaurant_id:string;order_date:string;catalog_id:string;row_number:number;product_name:string;profit_code:string;unit:string;quantity:string|number;unit_price:string|number;amount:string|number;photo_path:string|null;version:number;purchased_at:string;updated_at:string};
export type MarketPrevious={date:string;price:string;restaurant:string;unit?:string};
export type MarketRestaurant={id:string;name:string;label:string};
export type MarketRow={restaurantId:string;restaurant:string;orderDate:string;line:RequestLine;actual:MarketActual|null;photoUrl:string|null;previous:MarketPrevious|null;previousByUnit?:Record<string,MarketPrevious>;isOrdered?:boolean;selectedUnit?:string};
export const marketUnit=(unit:string)=>comparableUnit(unit)||unit.trim().toLocaleLowerCase("uk");
export const marketUnits=(original:string)=>[...new Set(["шт","кг","л","банка",marketUnit(original)].filter(Boolean))];
export const marketKey=(restaurant:string,catalog:string,row:number)=>[restaurant,catalog,row].join(":");
export function marketLineKey(line:{profitCode:string;name:string;unit:string}){
 const normalize=(x:string)=>x.trim().toLocaleLowerCase("uk").replace(/\s+/g," ");
 return JSON.stringify([line.profitCode.trim()||"name:"+normalize(line.name),marketUnit(line.unit)]);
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

/** Do not combine different units or conflicting product names, even when codes repeat. */
export function groupMarketRows(rows:MarketRow[]){
 const groups=new Map<string,{key:string;name:string;profitCode:string;unit:string;rows:MarketRow[];quantities:Record<string,string>;total:string}>();
 for(const row of rows){
  const unit=marketUnit(row.line.unit);
  const name=row.line.name.trim().toLocaleLowerCase("uk").replace(/\s+/g," ");
  const key=JSON.stringify([row.line.profitCode.trim(),name,unit]);
  if(!groups.has(key))groups.set(key,{key,name:row.line.name,profitCode:row.line.profitCode,unit,rows:[],quantities:{},total:"0"});
  const group=groups.get(key)!;
  const q=new Decimal(row.line.quantity);
  group.rows.push(row);
  group.quantities[row.restaurantId]=new Decimal(group.quantities[row.restaurantId]??0).plus(q).toFixed();
  group.total=new Decimal(group.total).plus(q).toFixed();
 }
 return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,"uk")||a.unit.localeCompare(b.unit,"uk"));
}
export function marketRestaurant(name:string){
 const n=name.toLowerCase();
 if(n.includes("kolyba")||n.includes("колиб")||n.includes("колыб"))return {rank:0,label:"Колиба"};
 if(n.includes("gaucho")||n.includes("гаучо"))return {rank:1,label:"Гаучо"};
 if(n.includes("kin kao")||n.includes("кін као")||n.includes("кин као"))return {rank:2,label:"Кін Као"};
 if(n.includes("happy")||n.includes("хеппі")||n.includes("хеппи"))return {rank:3,label:"Хеппі"};
 if(n.includes("їдальня")||n.includes("столов"))return {rank:4,label:"Їдальня №1"};
 return {rank:100,label:name};
}
export function marketGroupPrice(rows:MarketRow[],unit:string){
 const candidates=rows.flatMap(r=>{
  const p=r.previousByUnit?.[unit]??(marketUnit(r.line.unit)===unit?r.previous:null);
  return p?[p]:[];
 });
 return candidates.sort((a,b)=>b.date.localeCompare(a.date))[0]??null;
}

export function marketGroupUnit(rows:MarketRow[],original:string){
 const chosen=[...new Set(rows.flatMap(r=>r.selectedUnit?[marketUnit(r.selectedUnit)]:[]))];
 if(chosen.length===1)return chosen[0];
 const actual=[...new Set(rows.flatMap(r=>r.actual?[marketUnit(r.actual.unit)]:[]))];
 return chosen.length===0&&actual.length===1?actual[0]:marketUnit(original)||"шт";
}
