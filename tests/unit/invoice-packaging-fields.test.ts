import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { InvoicePackagingFields } from "@/components/invoices/invoice-packaging-fields";
import { confirmItemSchema } from "@/lib/validation/invoice";
import { normalizeProfitReceipt } from "@/lib/profit-export";
describe("packaging entry",()=>{
  it.each(["шт","кг","л","пл","уп"])("renders empty editable packaging fields for %s",unit=>{
    const html=renderToStaticMarkup(createElement(InvoicePackagingFields,{unit,size:"",measurement:"",onSize:()=>{},onMeasurement:()=>{}}));
    expect(html).toContain('Дані про упаковку');expect(html).toContain('inputMode="decimal"');expect(html).toContain('<select');expect(html).toContain('value="мл"');expect(html).toContain('value="кг"');
  });
  it("keeps package metadata optional and separate from quantity",()=>{
    const base={name_raw:"Соус",unit:"шт",quantity:"3",unit_price:"300",line_total:"900"};
    expect(confirmItemSchema.parse(base)).toMatchObject({quantity:"3",package_size:null,package_unit:null});
    expect(confirmItemSchema.parse({...base,package_size:"453",package_unit:"г"})).toMatchObject({quantity:"3",package_size:"453",package_unit:"г"});
    expect(normalizeProfitReceipt({name:"Соус",unit:"шт",quantity:3,packageSize:453,packageUnit:"г",code:null,productId:null})).toMatchObject({normalizedQuantity:"1.359",normalizedUnit:"кг"});
  });
});
