import { describe,it,expect } from "vitest";
import { cleanEntries,groupProcurement,procurementInput,procurementEntryIssues,validateEntries,type ProcurementCatalog } from "@/lib/procurement";
import { procurementPdf } from "@/lib/procurement-pdf";
const row={row:6,supplier:"Постачальник А",profitCode:"001",name:"Курка",unit:"кг",averageWeight:"1",kg:""};
const catalogs:ProcurementCatalog[]=[
 {id:"a",position:1,title:"М'ясо",rows:[row,{...row,row:7,name:"Риба",profitCode:"002"},{...row,row:8,name:"Олія",supplier:"Б",profitCode:"003"}]},
 {id:"b",position:2,title:"Овочі",rows:[{...row,row:6,supplier:"постачальник А",name:"Картопля",profitCode:"004"}]},
];
describe("procurement",()=>{
 it("preserves code and groups ordered positions across categories, excludes blanks and zero",()=>{
  const groups=groupProcurement(catalogs,[{catalog_id:"a",version:1,entries:{6:{quantity:"2.5",note:"терміново"},7:{quantity:"0"},8:{balance:"5"}}},{catalog_id:"b",version:1,entries:{6:{quantity:"7"}}}]);
  expect(groups).toHaveLength(1);expect(groups[0].items.map(x=>[x.name,x.profitCode,x.quantity])).toEqual([["Курка","001","2.5"],["Картопля","004","7"]]);
 });
 it("validates row identity and name for unnamed placeholders",()=>{
  expect(validateEntries([row],{6:{quantity:"1"},9:{quantity:"5"}})).toBe(false);
  expect(validateEntries([{...row,name:""}],{6:{quantity:"1"}})).toBe(false);
  expect(validateEntries([{...row,name:""}],{6:{quantity:"1",customName:"Товар"}})).toBe(true);
 });
 it("retains zero and normalizes comma decimals",()=>{
  const result=procurementInput.parse({restaurantId:"11111111-1111-4111-8111-111111111111",catalogId:"11111111-1111-4111-8111-111111111111",day:"2026-12-27",version:null,entries:cleanEntries({6:{quantity:"1,25",balance:"0",note:""}})});
  expect(result.entries).toEqual({6:{quantity:"1.25",balance:"0"}});
 });
 it("creates printable Cyrillic PDF",async()=>{
  const pdf=await procurementPdf("Ресторан","2026-12-27",groupProcurement(catalogs,[{catalog_id:"a",version:1,entries:{6:{quantity:"2"}}}]));
  expect(pdf.subarray(0,5).toString()).toBe("%PDF-");expect(pdf.length).toBeGreaterThan(3000);
 });
});

it("reports exactly the bad cells for decimal format and missing product names, clearing corrected fields",()=>{
 const rows=[row,{...row,row:7,name:""}];
 expect(procurementEntryIssues(rows,{6:{quantity:"-3",balance:"abc",consumption:"1,25",note:"ok"},7:{quantity:"2"}})).toEqual([
  {row:"6",field:"quantity",reason:"invalidNumber"},
  {row:"6",field:"balance",reason:"invalidNumber"},
  {row:"7",field:"customName",reason:"requiredName"},
 ]);
 expect(procurementEntryIssues(rows,{6:{quantity:"3",balance:"0",consumption:"1,25",note:"ok"},7:{quantity:"2",customName:"Новий товар"}})).toEqual([]);
 expect(procurementEntryIssues(rows,{6:{quantity:"",balance:"",consumption:" "},7:{quantity:"0"}})).toEqual([]);
 expect(procurementEntryIssues(rows,{6:{quantity:"1.12345",note:"x".repeat(1001)}})).toEqual([
  {row:"6",field:"quantity",reason:"invalidNumber"},
  {row:"6",field:"note",reason:"tooLong"},
 ]);
 expect(procurementEntryIssues(rows,{9:{quantity:"1"}})).toEqual([{row:"9",field:null,reason:"unknownRow"}]);
});

it("separates online, cash, mixed and unmarked purchase routes without duplicating lines or losing supplier details",async()=>{
 const {splitProcurementByMethod}=await import("@/lib/procurement");
 const {procurementTotal,consolidateProcurement}=await import("@/lib/procurement-prices");
 const group={supplier:"A",supplierId:"supplier-a",legalType:"fop" as const,edrpou:"12345678",items:[
  {...row,kg:"м",name:"М'ясо",quantity:"2",note:"",category:"М'ясо",restaurant:"Happy",estimatedTotal:"12.50"},
  {...row,kg:"Л",name:"Овочі",quantity:"3",note:"",category:"Овочі",restaurant:"Happy",estimatedTotal:"20.00"},
  {...row,kg:" М / Л ",name:"Олія",quantity:"1",note:"",category:"Інше",restaurant:"Kin Kao",estimatedTotal:"5.00"},
  {...row,kg:"",name:"Новий товар",quantity:"1",note:"",category:"Інше",restaurant:"Kin Kao"},
 ]};
 const groups=consolidateProcurement([[group]]);
 const sections=splitProcurementByMethod(groups);
 expect(sections.map(x=>x.key)).toEqual(["online","cash","either","unknown"]);
 expect(sections.map(x=>x.groups[0].items[0].name)).toEqual(["М'ясо","Овочі","Олія","Новий товар"]);
 expect(sections.every(x=>x.groups[0].supplierId==="supplier-a"&&x.groups[0].edrpou==="12345678")).toBe(true);
 expect(procurementTotal(sections.flatMap(x=>x.groups))).toEqual(procurementTotal(groups));
 const pdf=await procurementPdf("Всі ресторани","2026-12-29",groups,true);
 expect(pdf.subarray(0,5).toString()).toBe("%PDF-");
});

it("hides unrequested catalogue rows while keeping saved entries and permitting restoration",async()=>{
 const {procurementRowVisible}=await import("@/lib/procurement");
 const hidden={...row,hidden:true};
 expect(procurementRowVisible(hidden,undefined)).toBe(false);
 expect(procurementRowVisible(hidden,{},true)).toBe(true);
 expect(procurementRowVisible(hidden,{quantity:"3"})).toBe(true);
 expect(procurementRowVisible({...hidden,hidden:false},undefined)).toBe(true);
 const catalogs=[{id:"a",position:1,title:"М'ясо",rows:[hidden]}];
 expect(groupProcurement(catalogs,[{catalog_id:"a",version:1,entries:{6:{quantity:"3"}}}])[0].items[0].quantity).toBe("3");
});
