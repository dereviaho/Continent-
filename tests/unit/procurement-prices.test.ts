import {describe,it,expect} from "vitest";
import {priceProcurement,consolidateProcurement,procurementTotal} from "@/lib/procurement-prices";
import type {ProcurementGroup} from "@/lib/procurement";
import type {PurchaseObservation} from "@/lib/procurement-supplier-analysis";
const item={row:1,supplier:"A",name:"Курка",profitCode:"001",unit:"кг",averageWeight:"",kg:"",quantity:"2.5",note:"",category:"М'ясо"};
const group:ProcurementGroup={supplier:"A",supplierId:"A",items:[item]};
function line(id:string,date:string,price:number,supplier="A"):PurchaseObservation{
 return {invoice_id:id,profit_code:"001",profit_code_set:true,products:null,quantity:10,unit:"кг",unit_price:price,line_total:price*10,package_size:null,package_unit:null,discount_amount:null,discount_percent:null,vat_rate:null,invoices:{supplier_id:supplier,invoice_date:date,confirmed_at:date+"T12:00:00Z",prices_include_vat:true,vat_amount:null,vat_rate:null,discount_amount:null,discount_percent:null,math_issues:[],currency:"UAH",status:"confirmed"}};
}
describe("procurement estimates",()=>{
 it("uses latest supplier invoice, not average or cheapest",()=>{
  const priced=priceProcurement([group],[line("1","2026-11-01",10),line("2","2026-12-26",13),line("3","2026-12-27",1,"B")],"Happy");
  expect(priced[0].items[0]).toMatchObject({lastPrice:"13.0000",lastPriceDate:"2026-12-26",estimatedTotal:"32.50",restaurant:"Happy"});
 });
 it("keeps no-price items and counts them without inventing a cost",()=>{
  const priced=priceProcurement([group],[line("1","2026-12-26",13,"B")],"Happy");
  expect(priced[0].items[0].estimatedTotal).toBeUndefined();
  expect(procurementTotal(priced)).toEqual({total:"0.00",missing:1});
 });
 it("consolidates same supplier while retaining restaurant-specific prices and quantities",()=>{
  const happy=priceProcurement([group],[line("1","2026-12-26",13)],"Happy");
  const kin=priceProcurement([group],[line("2","2026-12-27",20)],"Kin Kao");
  const consolidated=consolidateProcurement([happy,kin]);
  expect(consolidated).toHaveLength(1);
  expect(consolidated[0].items.map(i=>[i.restaurant,i.estimatedTotal])).toEqual([["Happy","32.50"],["Kin Kao","50.00"]]);
  expect(procurementTotal(consolidated)).toEqual({total:"82.50",missing:0});
 });
 it("rejects ambiguous package or inconsistent latest line rather than inventing a price",()=>{
  const bad=line("2","2026-12-27",20);bad.line_total=5;
  expect(priceProcurement([group],[line("1","2026-12-26",13),bad],"Happy")[0].items[0].lastPrice).toBeUndefined();
 });
});
