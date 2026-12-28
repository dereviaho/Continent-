import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ProcurementForm } from "@/components/procurement/procurement-form";

const row={row:1,supplier:"Test",profitCode:"001",name:"Test item",unit:"кг",averageWeight:"",kg:""};
const catalogs=[{id:"catalog-a",title:"A",position:1,rows:[row,{...row,row:2,name:""}]},{id:"catalog-b",title:"B",position:2,rows:[row]}];

it("highlights the invalid cells on mobile and desktop, and marks other affected categories",()=>{
 const html=renderToStaticMarkup(createElement(ProcurementForm,{restaurants:[{id:"restaurant",name:"Test restaurant"}],restaurantId:"restaurant",day:"2026-12-28",catalogs,orders:[
  {catalog_id:"catalog-a",version:1,entries:{1:{quantity:"2a",balance:"3"},2:{quantity:"1"}}},
  {catalog_id:"catalog-b",version:1,entries:{1:{consumption:"-1"}}},
 ]}));
 expect(html.match(/aria-invalid="true"/g)).toHaveLength(4);
 expect(html).toContain('aria-describedby="procurement-catalog-a-1-quantity-desktop-error"');
 expect(html).toContain('aria-describedby="procurement-catalog-a-2-customName-mobile-error"');
 expect(html).not.toContain('aria-describedby="procurement-catalog-a-1-balance-desktop-error"');
 expect(html).toContain("Помилок у полях: 3");
 expect(html).toContain("Вкажіть назву замовленого товару.");
 expect(html).toContain("До першої помилки");
});
