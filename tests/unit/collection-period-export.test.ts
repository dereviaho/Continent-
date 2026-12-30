import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/collection/export/route";
import type { CollectionReport } from "@/lib/cash-collection";
const mocks=vi.hoisted(()=>({from:vi.fn(),getSession:vi.fn(),access:vi.fn(),filters:vi.fn(),pages:vi.fn()}));
vi.mock("@/lib/auth",()=>({getSession:mocks.getSession}));
vi.mock("@/lib/collection-access",()=>({getCollectionAccess:mocks.access}));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>({from:mocks.from})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({rpc:async()=>({data:true})})}));
const restaurants=[{id:"00000000-0000-4000-8000-000000000001",name:"Happy Grill"},{id:"00000000-0000-4000-8000-000000000002",name:"Kin Kao"},{id:"00000000-0000-4000-8000-000000000003",name:"Їдальня №1"}];
const saved=(restaurant_id:string,report_date:string,amounts:Record<string,string>,note=""):CollectionReport=>({restaurant_id,report_date,amounts,note,banquet_prepayments:[],version:1,updated_at:report_date});
let reports:CollectionReport[];
const go=(query:string)=>GET(new NextRequest("https://example.test/api/collection/export?"+query),{params:Promise.resolve({})});
const file=async(response:Response)=>{expect(response.status).toBe(200);const wb=new ExcelJS.Workbook();await wb.xlsx.load(await response.arrayBuffer());return wb;};
const col=(sheet:ExcelJS.Worksheet,label:string)=>{let n=0;sheet.getRow(1).eachCell((c,i)=>{if(c.value===label)n=i;});expect(n).toBeGreaterThan(0);return n;};

beforeEach(()=>{
  vi.clearAllMocks();
  reports=[
    saved(restaurants[0].id,"2026-12-23",{turnover:"5000",service:"100",blogger:"50",dj:"50",hookah:"400",expenses:"0",total:"999"},"Перевірено"),
    saved(restaurants[1].id,"2026-12-24",{turnover:"7000",service:"100",blogger:"50",dj:"50",hookah:"400",expenses:"13",total:"999",cash_handed_over:"6700"}),
    saved(restaurants[0].id,"2026-12-25",{turnover:"1000",service:"0",expenses:"100"}),
    saved(restaurants[2].id,"2026-12-24",{turnover:"9999",canteen_cash_1:"7777",canteen_kitchen_morning:"100",canteen_purchase_ve:"123"}),
  ];
  reports[0].amounts.extra_expense_1="10";reports[0].expense_comments={extra_expense_1:"Матеріали"};
  reports[0].banquet_prepayments=[{amount:"123.45",banquetDate:"2027-01-02",note:"Зал 1"},{amount:"500",banquetDate:"2027-01-03",note:"Зал 2"}];
  mocks.access.mockResolvedValue({view:true,edit:true});
  mocks.getSession.mockResolvedValue({id:"synthetic-user",organizationId:"synthetic-org",role:"owner",restaurantIds:restaurants.map(r=>r.id)});
  mocks.from.mockImplementation((table:string)=>{
    let selected:string|undefined, selectedIds:string[]|undefined, lower:string|undefined, upper:string|undefined;
    const q={
      select:()=>q,order:()=>q,
      eq:(key:string,value:string)=>{mocks.filters(table,key,value);if(key==="id")selected=value;return q;},
      in:(key:string,values:string[])=>{mocks.filters(table,key,values);selectedIds=values;return q;},
      gte:(key:string,value:string)=>{mocks.filters(table,key,value);lower=value;return q;},
      lte:(key:string,value:string)=>{mocks.filters(table,key,value);upper=value;return q;},
      then:(resolve:(data:unknown)=>void)=>resolve({data:restaurants.filter(r=>!selected||r.id===selected),error:null}),
      range:async(start:number,end:number)=>{mocks.pages(start,end);if(table==="accounting_collection_reports")return {data:[{report_date:"2026-12-26",amounts:{accounting_entry_1:"123.45"},comments:{accounting_entry_1:"Каса"},version:1,updated_at:"2026-12-26"}].filter(r=>(!lower||r.report_date>=lower)&&(!upper||r.report_date<=upper)).slice(start,end+1),error:null};return {data:reports.filter(r=>selectedIds?.includes(r.restaurant_id)&&(!lower||r.report_date>=lower)&&(!upper||r.report_date<=upper)).slice(start,end+1),error:null};},
    };return q;
  });
});

it("exports all restaurants in one combined sheet and individual restaurant sheets without fake reports",async()=>{
  const wb=await file(await go("mode=all&from=2026-12-25&to=2026-12-25&restaurant="));
  expect(wb.worksheets.map(s=>s.name)).toEqual(["Усі звіти","Happy Grill","Kin Kao","Бухгалтерія","Передоплати"]);
  const all=wb.getWorksheet("Усі звіти")!;
  expect(all.rowCount).toBe(5);
  expect(all.getCell(2,1).value).toBe("2026-12-23");
  expect(all.getCell(2,2).value).toBe("Happy Grill");
  expect(all.getCell(2,col(all,"Всього після обслуговування")).value).toBe(4276.55);
  expect(all.getCell(2,col(all,"Всього (нижній підсумок)")).value).toBe(3766.55);
  expect(all.getCell(3,col(all,"Всього (нижній підсумок)")).value).toBe(6800);
  expect(all.getCell(3,col(all,"Кальянник")).value).toBeNull();
  expect(all.getCell(2,col(all,"Всього витрати блоку 4")).value).toBe(510);
  expect(all.getCell(2,col(all,"Додаткова витрата 1")).value).toBe(10);
  expect(all.getCell(2,col(all,"Додаткова витрата 1 · Коментар")).value).toBe("Матеріали");
  expect(all.getCell(3,col(all,"Всього витрати блоку 4")).value).toBe(100);
  expect(all.getCell(4,col(all,"Всього витрати блоку 4")).value).toBeNull();
  expect(all.getCell(2,col(all,"Виторг за мінусом банкетів")).value).toBe(4376.55);
  expect(all.getCell(2,col(all,"Передоплата за банкет на майбутні місяці")).value).toBe(623.45);
  expect(all.getCell(3,col(all,"Итого")).value).toBe(6800);
  expect(all.getCell(3,col(all,"Здана готівка в інкасацію")).value).toBe(6700);
  expect(all.getCell(2,col(all,"Примітка")).value).toBe("Перевірено");
  expect(wb.getWorksheet("Happy Grill")!.rowCount).toBe(3);
  expect(wb.getWorksheet("Їдальня №1")).toBeUndefined();
  expect(mocks.filters).toHaveBeenCalledWith("cash_collection_reports","restaurant_id",[restaurants[0].id,restaurants[1].id]);
  expect(all.getCell(5,2).value).toBe("Бухгалтерія");
  expect(all.getCell(5,col(all,"Всього бухгалтерія")).value).toBe(123.45);
  expect(all.getCell(5,col(all,"Внесення 1 · Коментар")).value).toBe("Каса");
  const banquets=wb.getWorksheet("Передоплати")!;
  expect(banquets.getRow(2).values).toEqual([undefined,"2026-12-23","Happy Grill",1,123.45,"2027-01-02","Зал 1","Передоплата за банкет на майбутні місяці"]);
  expect(banquets.rowCount).toBe(3);
  expect(mocks.filters).toHaveBeenCalledWith("cash_collection_reports","organization_id","synthetic-org");
  expect(mocks.filters).not.toHaveBeenCalledWith("cash_collection_reports","report_date",expect.anything());
});

it("exports only selected restaurant and date range; not a second restaurant or empty days",async()=>{
  const response=await go("mode=period&restaurant="+restaurants[0].id+"&from=2026-12-24&to=2026-12-26");
  expect(response.headers.get("content-disposition")).toContain("2026-12-24_2026-12-26");
  const wb=await file(response);
  expect(wb.worksheets.map(s=>s.name)).toEqual(["Happy Grill","Передоплати"]);
  expect(wb.worksheets[0].rowCount).toBe(2);
  expect(wb.worksheets[0].getCell("A2").value).toBe("2026-12-25");
  expect(wb.worksheets[1].rowCount).toBe(1);
  expect(mocks.filters).toHaveBeenCalledWith("cash_collection_reports","restaurant_id",[restaurants[0].id]);
  expect(mocks.filters).toHaveBeenCalledWith("cash_collection_reports","report_date","2026-12-24");
  expect(mocks.filters).toHaveBeenCalledWith("cash_collection_reports","report_date","2026-12-26");
});

it("pages beyond the first cap instead of silently losing old reports",async()=>{
  reports=Array.from({length:501},(_,i)=>saved(restaurants[0].id,new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),{turnover:"1"}));
  const wb=await file(await go("mode=all&restaurant="+restaurants[0].id));
  expect(mocks.pages.mock.calls).toEqual([[0,499],[500,999]]);
  expect(wb.worksheets[0].rowCount).toBe(502);
});

it("rejects invalid period and preserves access restrictions",async()=>{
  for(const query of ["mode=period&from=2026-12-31&to=2026-12-01","mode=period&from=2026-02-30&to=2026-12-01","mode=all&day=2026-12-24","mode=invalid","mode=period&from=2026-12-01"]){
    expect((await go(query)).status).toBe(422);
  }
  expect(mocks.from).not.toHaveBeenCalled();
  expect((await go("mode=all&restaurant=00000000-0000-4000-8000-000000000099")).status).toBe(404);
  mocks.getSession.mockResolvedValue({id:"synthetic-user",organizationId:"synthetic-org",role:"restaurant_admin",restaurantIds:[restaurants[0].id]});
  expect((await go("mode=all")).status).toBe(403);
  mocks.getSession.mockResolvedValue({id:"synthetic-user",organizationId:"synthetic-org",role:"accountant",restaurantIds:restaurants.map(r=>r.id)});
  mocks.access.mockResolvedValue({view:false,edit:false});
  expect((await go("mode=all")).status).toBe(403);
});

it("exports range PDF with the same restaurant and date scoping",async()=>{
 const response=await go("mode=period-pdf&restaurant="+restaurants[0].id+"&from=2026-12-23&to=2026-12-25");
 expect(response.status).toBe(200);expect(response.headers.get("content-type")).toBe("application/pdf");
 expect(Buffer.from(await response.arrayBuffer()).subarray(0,5).toString()).toBe("%PDF-");
 expect(mocks.filters).toHaveBeenCalledWith("cash_collection_reports","restaurant_id",[restaurants[0].id]);
 expect(mocks.filters).toHaveBeenCalledWith("cash_collection_reports","report_date","2026-12-23");
});

it("exports the canteen separately for a selected date range and all time",async()=>{
  for(const query of ["mode=all&restaurant="+restaurants[2].id,"mode=period&restaurant="+restaurants[2].id+"&from=2026-12-23&to=2026-12-25"]){
    const wb=await file(await go(query));
    expect(wb.worksheets.map(s=>s.name)).toEqual(["Їдальня №1"]);
    const sheet=wb.worksheets[0];
    expect(sheet.rowCount).toBe(2);
    expect(sheet.getCell(2,col(sheet,"Выторг")).value).toBe(7777);
    expect(sheet.getCell(2,col(sheet,"Утро счётчик кухня")).value).toBe(100);
    expect(sheet.getCell(2,col(sheet,"закупка В.Є.")).value).toBe(123);
    expect(sheet.getCell(2,col(sheet,"Всього")).value).toBe(7654);
  }
  expect(mocks.filters).toHaveBeenCalledWith("cash_collection_reports","restaurant_id",[restaurants[2].id]);
});

it("exports period accounting without restaurant reports",async()=>{
 const wb=await file(await go("mode=period&restaurant=accounting&from=2026-12-25&to=2026-12-26"));
 expect(wb.worksheets.map(s=>s.name)).toEqual(["Бухгалтерія"]);
 expect(wb.worksheets[0].getCell(2,col(wb.worksheets[0],"Всього бухгалтерія")).value).toBe(123.45);
 expect(mocks.filters).not.toHaveBeenCalledWith("cash_collection_reports","organization_id",expect.anything());
});
