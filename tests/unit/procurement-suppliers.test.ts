import { describe,expect,it } from "vitest";
import { analysisKey,analyzeProcurementSuppliers,type PurchaseObservation } from "@/lib/procurement-supplier-analysis";
import { cleanEntries,groupProcurement,procurementInput,type ProcurementCatalog,type ProcurementSupplier } from "@/lib/procurement";
const A="00000000-0000-4000-8000-000000000001",B="00000000-0000-4000-8000-000000000002",C="00000000-0000-4000-8000-000000000003";
const suppliers:ProcurementSupplier[]=[{id:A,name:"A",is_archived:false},{id:B,name:"B",is_archived:false},{id:C,name:"C",is_archived:true}];
const row={row:1,supplier:"A",profitCode:"00001",name:"Test product",unit:"кг",averageWeight:"",kg:""};
const catalogs:ProcurementCatalog[]=[{id:A,title:"Test",position:1,rows:[row,{...row,row:2,name:"Другий",supplier:"B"}]}];
const line=(supplier:string,qty:number,price:number,changes:Partial<PurchaseObservation>={}):PurchaseObservation=>{
 return {invoice_id:supplier+qty,profit_code:"00001",profit_code_set:true,products:null,quantity:qty,unit:"кг",unit_price:price,line_total:qty*price,package_size:null,package_unit:null,discount_amount:null,discount_percent:null,vat_rate:null,
 invoices:{supplier_id:supplier,invoice_date:"2026-12-26",prices_include_vat:true,vat_amount:null,vat_rate:null,discount_amount:null,discount_percent:null,math_issues:[],currency:"UAH",status:"confirmed"},...changes};
};
describe("supplier recommendation",()=>{
 it("ranks gross weighted prices using actual ordered volumes and unique invoices",()=>{
  const a1=line(A,10,100),a2=line(A,30,80),b=line(B,20,90);
  const result=analyzeProcurementSuppliers(catalogs,suppliers,[a1,a2,b,line(C,100,10)]);
  expect(result[analysisKey(row)!]).toEqual([
   {supplierId:A,avgPrice:"85.0000",quantity:"40",invoices:2,latestDate:"2026-12-26",unit:"кг",pack:""},
   {supplierId:B,avgPrice:"90.0000",quantity:"20",invoices:1,latestDate:"2026-12-26",unit:"кг",pack:""}
  ]);
 });
 it("uses gross prices with known tax; excludes stale discrepancies, mismatched units and unconfirmed data",()=>{
  const a=line(A,10,100);
  const b=line(B,10,90);b.invoices.prices_include_vat=false;b.invoices.vat_amount=180;b.vat_rate=20;
  const bad=line(B,90,1);bad.invoices.math_issues=[{}];
  const unclear=line(A,90,1);unclear.invoices.prices_include_vat=false;
  const mismatch=line(B,90,1,{unit:"л"});
  const unconfirmed=line(B,90,1);unconfirmed.invoices.status="pending_review";
  const code=line(B,90,1,{profit_code:"00002"});
  const result=analyzeProcurementSuppliers(catalogs,suppliers,[a,b,bad,unclear,mismatch,unconfirmed,code]);
  expect(result[analysisKey(row)!].map(x=>[x.supplierId,x.avgPrice,x.quantity])).toEqual([[A,"100.0000","10"],[B,"108.0000","10"]]);
 });
 it("does not compare different package sizes or assume a missing code",()=>{
  const packed={...row,unit:"пачка"};
  const list=[{...catalogs[0],rows:[packed]}];
  const a=line(A,10,100,{unit:"пач",package_size:1,package_unit:"кг"}),b=line(B,10,40,{unit:"пач",package_size:300,package_unit:"г"});
  expect(analyzeProcurementSuppliers(list,suppliers,[a,b])).toEqual({});
  expect(analyzeProcurementSuppliers(catalogs,suppliers,[line(A,1,1,{profit_code:null,profit_code_set:true,products:{profit_code:"00001"}})])).toEqual({});
 });
 it("preserves chosen supplier ID and groups PDF positions by canonical supplier",()=>{
  const entries=procurementInput.parse({restaurantId:A,catalogId:A,day:"2026-12-28",version:null,entries:cleanEntries({1:{quantity:"2",supplierId:B},2:{quantity:"3"}})}).entries;
  const groups=groupProcurement(catalogs,[{catalog_id:A,entries,version:1}],suppliers);
  expect(groups).toHaveLength(1);
  expect(groups[0].supplier).toBe("B");
  expect(groups[0].items.map(x=>x.quantity)).toEqual(["2","3"]);
  expect(()=>groupProcurement(catalogs,[{catalog_id:A,entries,version:1}],[])).toThrow("Unavailable selected");
 });
});
