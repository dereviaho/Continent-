import {describe,expect,it} from "vitest";
import {procurementAdminCatalogs,procurementAdminEntryAllowed,procurementAdminExportRows,procurementAdminOrders,type ProcurementCatalog,type ProcurementOrder} from "@/lib/procurement";
import {procurementAdminPdfDefinition,procurementAdminPdf} from "@/lib/procurement-admin-pdf";
const catalogs:ProcurementCatalog[]=[{id:"a",position:1,title:"Kitchen",rows:[{row:1,supplier:"PRIVATE_VENDOR",name:"Potato",profitCode:"123456",averageWeight:"0.5",kg:"Л",unit:"кг"},{row:2,supplier:"PRIVATE_SECOND_VENDOR",name:"Onion",profitCode:"555",averageWeight:"1",kg:"М",unit:"кг"}]}];
const orders:ProcurementOrder[]=[{catalog_id:"a",version:9,entries:{"1":{quantity:"2",balance:"1",note:"test comment",supplierId:"SECRET_ID",purchaseMethod:"cash",consumption:"999.99"},"2":{supplierId:"SECRET2",purchaseMethod:"online"}}}];
describe("procurement administrator scope",()=>{
 it("does not serialize hidden catalogue or order values and retains visible fields",()=>{
  const cats=procurementAdminCatalogs(catalogs),drafts=procurementAdminOrders(orders),serialized=JSON.stringify({cats,drafts});
  for(const secret of ["PRIVATE_VENDOR","PRIVATE_SECOND_VENDOR","SECRET_ID","SECRET2","purchaseMethod","consumption","999.99"])expect(serialized).not.toContain(secret);
  expect(cats[0].rows[0]).toEqual({row:1,name:"Potato",profitCode:"123456",averageWeight:"0.5",unit:"кг",hidden:undefined,supplier:"",kg:""});
  expect(drafts).toEqual([{catalog_id:"a",version:9,entries:{"1":{quantity:"2",balance:"1",note:"test comment"}}}]);
  expect(orders[0].entries["2"].supplierId).toBe("SECRET2");
 });
 it("rejects any admin submission with hidden fields, even empty values",()=>{
  expect(procurementAdminEntryAllowed(procurementAdminOrders(orders)[0].entries)).toBe(true);
  for(const field of ["supplierId","purchaseMethod","consumption"])expect(procurementAdminEntryAllowed({"1":{[field]:""}})).toBe(false);
 });
 it("exports ordered visible quantities with no supplier, method, consumption or price",async()=>{
  const rows=procurementAdminExportRows(catalogs,orders);
  expect(rows).toEqual([{category:"Kitchen",profitCode:"123456",name:"Potato",averageWeight:"0.5",unit:"кг",quantity:"2",balance:"1",note:"test comment"}]);
  const content=JSON.stringify(procurementAdminPdfDefinition("Happy Grill","2026-12-29",rows));
  for(const secret of ["PRIVATE_VENDOR","SECRET_ID","999.99","Постачальник","М/Л","Ціна","Витрата"])expect(content).not.toContain(secret);
  for(const visible of ["Potato","123456","0.5","Залишок","Замовлення","test comment"])expect(content).toContain(visible);
  expect((await procurementAdminPdf("Happy Grill","2026-12-29",rows)).subarray(0,5).toString()).toBe("%PDF-");
 });
});
