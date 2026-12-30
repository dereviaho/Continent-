import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {describe,it,expect,vi} from "vitest";
import {ProcurementForm} from "@/components/procurement/procurement-form";
import {procurementAdminCatalogs,procurementAdminOrders,type ProcurementCatalog,type ProcurementOrder} from "@/lib/procurement";
vi.mock("next/navigation",()=>({useRouter:()=>({refresh(){}})}));
vi.mock("@/lib/i18n/client",()=>({useT:()=>({locale:"uk",t:(key:string)=>key})}));
const catalogs:ProcurementCatalog[]=[{id:"a",position:1,title:"Kitchen",rows:[{row:1,supplier:"HIDDEN_VENDOR_NAME",profitCode:"123456",name:"Potato",averageWeight:"0.5",kg:"Л",unit:"кг"}]}];
const orders:ProcurementOrder[]=[{catalog_id:"a",version:1,entries:{"1":{quantity:"2",balance:"1",note:"visible note",consumption:"512345"}}}];
const shared={restaurants:[{id:"r",name:"Happy Grill"}],restaurantId:"r",day:"2026-12-29"};
describe("administrator procurement form",()=>{
 it("renders only permitted input columns in desktop table and mobile cards",()=>{
  const html=renderToStaticMarkup(createElement(ProcurementForm,{...shared,catalogs:procurementAdminCatalogs(catalogs),orders:procurementAdminOrders(orders),restricted:true}));
  for(const term of ["HIDDEN_VENDOR_NAME","512345","procurement.supplier","procurement.kg","procurement.consumption","procurement.chooseSupplier","procurement.historyExplanation","М/Л:"])expect(html).not.toContain(term);
  for(const term of ["Potato","123456","0.5","кг","procurement.quantity","procurement.balance","common.comment","visible note"])expect(html).toContain(term);
  for(const key of ["quantity","balance","note"])expect(html.match(new RegExp('data-procurement-field="'+key+'"',"g"))).toHaveLength(2);
  expect(html).not.toContain('data-procurement-field="consumption"');
 });
 it("preserves full supplier/method/consumption UI for owner/accountant",()=>{
  const html=renderToStaticMarkup(createElement(ProcurementForm,{...shared,catalogs,orders,canExportAll:true}));
  for(const term of ["HIDDEN_VENDOR_NAME","512345","procurement.supplier","procurement.kg","procurement.chooseSupplier","procurement.consumption","procurement.historyExplanation"])expect(html).toContain(term);
  expect(html.match(/data-procurement-field="consumption"/g)).toHaveLength(2);
 });
});
