import {describe,it,expect} from "vitest";
import {marketAmount,marketInput,priorMarketPrice,type MarketActual} from "@/lib/market-procurement";
import {effectivePurchaseMethod,groupProcurement,splitProcurementByMethod} from "@/lib/procurement";
import {isMarketOnly,marketPathAllowed} from "@/lib/hr-scope";
import {can,navForRole} from "@/lib/permissions";
const id="11111111-1111-4111-8111-111111111111";
const line={catalogId:id,row:1,category:"Овочі",supplierId:null,supplierName:"Ринок",profitCode:"123",name:"Картопля",unit:"кг",quantity:"5",purchaseMethod:"cash" as const};
const record:MarketActual={organization_id:id,restaurant_id:id,order_date:"2026-12-27",catalog_id:id,row_number:1,product_name:"Картопля",profit_code:"123",unit:"кг",quantity:4,unit_price:25,amount:100,photo_path:null,version:1,purchased_at:"2026-12-27T10:00:00Z",updated_at:"2026-12-27T10:00:00Z"};
describe("market purchases",()=>{
 it("calculates actual total, accepts decimal commas and rejects invalid quantity and price",()=>{
  expect(marketAmount("4,2","13,77")).toBe("57.83");
  expect(marketAmount("0","2")).toBeNull();
  const input={restaurantId:id,orderDate:"2026-12-29",catalogId:id,row:1,quantity:"5,2",price:"10,1",version:0};
  expect(marketInput.parse(input)).toMatchObject({quantity:"5.2",price:"10.1"});
  expect(marketInput.safeParse({...input,price:"-1"}).success).toBe(false);
 });
 it("uses previous actual price for same code and unit, not current or another unit",()=>{
  const h=[record,{...record,order_date:"2026-12-28",purchased_at:"2026-12-28T10:00:00Z",unit_price:30},{...record,order_date:"2026-12-29",purchased_at:"2026-12-29T10:00:00Z",unit_price:99},{...record,order_date:"2026-12-28",purchased_at:"2026-12-28T15:00:00Z",unit:"шт",unit_price:200}];
  expect(priorMarketPrice(line,h,"2026-12-29")?.unit_price).toBe(30);
 });
 it("only explicitly resolved ambiguous lines enter the appropriate export",()=>{
  expect(effectivePurchaseMethod("м","cash")).toBe("cash");
  expect(effectivePurchaseMethod("м",undefined)).toBe("online");
  const catalogs=[{id,position:1,title:"Овочі",rows:[{row:1,name:"Картопля",profitCode:"123",supplier:"Ринок",unit:"кг",averageWeight:"",kg:"м/л"}]}];
  const result=groupProcurement(catalogs,[{catalog_id:id,version:1,entries:{1:{quantity:"5",purchaseMethod:"cash"}}}]);
  expect(splitProcurementByMethod(result)[0].key).toBe("cash");
 });
 it("market-only accounts cannot access any other application feature",()=>{
  expect(isMarketOnly({cc_scope:"market_only"})).toBe(true);
  expect(isMarketOnly({cc_scope:"collection_only"})).toBe(false);
  expect(marketPathAllowed("/market-procurement")).toBe(true);
  expect(marketPathAllowed("/api/market-procurement")).toBe(true);
  for(const path of ["/","/procurement","/invoices","/collection","/api/employees/market","/api/procurement","/api/market-procurement/else"])expect(marketPathAllowed(path)).toBe(false);
  expect(can("market_buyer","manageMarketPurchases")).toBe(true);
  for(const capability of ["manageProcurement","uploadInvoices","manageEmployees","manageCollection","viewHrPreview"] as const)expect(can("market_buyer",capability)).toBe(false);
  expect(navForRole("market_buyer")).toEqual([]);
 });
});
