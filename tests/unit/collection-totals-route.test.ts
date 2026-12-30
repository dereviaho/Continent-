import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/collection/route";
import { POST as accountingPOST } from "@/app/api/collection/accounting/route";
import { GET } from "@/app/api/collection/export/route";

const mocks=vi.hoisted(()=>({from:vi.fn(),write:vi.fn(),getSession:vi.fn(),access:vi.fn()}));
vi.mock("@/lib/auth",()=>({getSession:mocks.getSession}));
vi.mock("@/lib/collection-access",()=>({getCollectionAccess:mocks.access}));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>({from:mocks.from})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({from:mocks.from,rpc:async()=>({data:true})})}));

const names=["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho","Їдальня №1"];
const restaurants=names.map((name,i)=>({id:"00000000-0000-4000-8000-00000000000"+(i+1),name}));
const day="2026-12-24";
const amounts={turnover:"10000",service:"1000",minibar:"500",nanny:"100",taxi:"100",turnover_subtotal:"999",total:"999",expenses:"999",collected:"8040",cash_handed_over:"2000",cash_fop:"5000",mono_tov_hall2:"999",mono_fop_hall2:"999",gardener:"50",freelance_worker:"30",freelance_waiter:"20",cash_issued_yb:"40",purchase:"60",household_purchase:"20"};
const ctx={params:Promise.resolve({})};
const url="https://example.test/api/collection";

beforeEach(()=>{
  vi.clearAllMocks();
  mocks.access.mockResolvedValue({view:true,edit:true});
  mocks.getSession.mockResolvedValue({id:"synthetic-user",organizationId:"synthetic-org",role:"owner",restaurantIds:restaurants.map(r=>r.id)});
  mocks.from.mockImplementation((table:string)=>{
    let selected:string|undefined;
    const result=()=>table==="restaurants"?restaurants.filter(r=>!selected||r.id===selected):restaurants.map(r=>({restaurant_id:r.id,amounts:r.name==="Їдальня №1"?{turnover:"10000",canteen_cash_1:"1234",canteen_cash_2:"500",canteen_card_1:"1000",canteen_card_2:"200",used_oil:"100",vlad_office:"123",glovo:"50",bolt:"20",canteen_kitchen_morning:"42",canteen_kitchen_evening:"43",canteen_corridor_morning:"44",canteen_corridor_evening:"45",canteen_purchase_kitchen:"50",canteen_purchase_ve:"20",canteen_freelance_staff:"10",canteen_stationery:"5",canteen_cartridge_refill:"4",canteen_household_purchase:"1"}:amounts,note:"",expense_comments:r.name==="Їдальня №1"?{}:{extra_expense_1:"Транспорт"},banquet_prepayments:[],version:1,report_date:day}));
    const q={
      select:()=>q,order:()=>q,in:()=>q,
      eq:(key:string,value:string)=>{if(key==="id")selected=value;return q;},
      then:(resolve:(v:unknown)=>void)=>resolve({data:result(),error:null}),
      maybeSingle:async()=>({data:table==="restaurants"?result()[0]:table==="accounting_collection_reports"?{report_date:day,amounts:{accounting_entry_1:"120.5",accounting_entry_2:"4.5"},comments:{accounting_entry_1:"Офис"},version:2,updated_at:"synthetic"}:{version:2,updated_at:"synthetic"},error:null}),
      single:async()=>({data:{version:1,updated_at:"synthetic"},error:null}),
      insert:(data:unknown)=>{mocks.write(data);return q;},
      update:(data:unknown)=>{mocks.write(data);return q;}
    };
    return q;
  });
});
it("recomputes totals server-side on creation and historical edit, ignoring submitted totals",async()=>{
  for(const version of [null,1]){
    const response=await POST(new NextRequest(url,{method:"POST",body:JSON.stringify({restaurantId:restaurants[0].id,reportDate:day,version,amounts,note:""})}),ctx);
    expect(response.status).toBe(200);
    expect(mocks.write).toHaveBeenLastCalledWith(expect.objectContaining({amounts:{...amounts,turnover_subtotal:"9000.00",total:"3720.00",expenses:"999",collected:"3720.00"}}));
  }
  mocks.access.mockResolvedValue({view:true,edit:false});
  expect((await POST(new NextRequest(url,{method:"POST",body:JSON.stringify({restaurantId:restaurants[0].id,reportDate:day,version:1,amounts,note:""})}),ctx)).status).toBe(403);
  expect(mocks.write).toHaveBeenCalledTimes(2);
});

it("exports calculated numeric totals for each restaurant and calculates collected cash",async()=>{
  const res=await GET(new NextRequest(url+"/export?day="+day),ctx);
  expect(res.status).toBe(200);
  const wb=new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  const sheet=wb.worksheets[0];
  const network=restaurants.slice(0,4);
  expect(sheet.getRow(2).values).toEqual([undefined,"",...network.map(r=>r.name),"Бухгалтерія"]);
  const values:Record<string,unknown[]>={};
  sheet.eachRow(row=>{const label=row.getCell(1).value;if(typeof label==="string")values[label]=network.map((_,i)=>row.getCell(i+2).value);});
  expect(sheet.getCell("A4").value).toBe("Виторг");
  const labels=Array.from({length:sheet.rowCount},(_,i)=>sheet.getCell(i+1,1).value);
  expect(labels.filter(label=>typeof label==="string"&&label.startsWith("Блок "))).toHaveLength(5);
  const paymentStart=labels.indexOf("К/к ТОВ");
  expect(labels.slice(paymentStart,paymentStart+10)).toEqual(["К/к ТОВ","К/к ФОП","Моно ТОВ","Моно ФОП","Б/н ТОВ","Б/н ФОП","Гот ТОВ","Гот ФОП","Б/н Болт","Б/н Глово"]);
  expect(labels.indexOf("Міні бар")).toBeLessThan(paymentStart);
  expect(labels.indexOf("Музична програма")).toBeGreaterThan(paymentStart);
  expect(labels.indexOf("Передоплата за банкет на майбутні місяці")).toBeLessThan(labels.indexOf("Музична програма"));
  for(const label of ["Передоплата за банкет на цей місяць","Банкет (нал)","Банкет (к/к і МОНО)"])expect(labels).toContain(label);
  expect(values["Виторг за мінусом банкетів"]).toEqual([10000,10000,10000,10000]);
  expect(values["Всього"]).toEqual([3720,3720,3620,3620]);
  expect(values["Влад офіс"]).toBeUndefined();
  expect(values["Утро счётчик кухня"]).toBeUndefined();
  expect(values["Вечер счётчик кухня"]).toBeUndefined();
  expect(values["Утро счётчик коридор"]).toBeUndefined();
  expect(values["Вечер счётчик коридор"]).toBeUndefined();
  expect(values["Наличные касса 1"]).toBeUndefined();
  expect(values["МОНО ТОВ 2-й зал"]).toBeUndefined();
  expect(values["МОНО ФОП 2-й зал"]).toBeUndefined();
  expect(values["Садівник"]).toEqual([50,50,50,50]);
  expect(values["Видача грошей ЮБ"]).toBeUndefined();
  expect(values["Госптовари"]).toEqual([20,20,20,20]);
  expect(values["Додаткова витрата 1 · Коментар"]).toEqual(["Транспорт","Транспорт","Транспорт","Транспорт"]);
  expect(values["Витрати"]).toBeUndefined();
  expect(values["Итого"]).toEqual([3720,3720,3620,3620]);
  expect(values["Здана готівка в інкасацію"]).toEqual([2000,2000,2000,2000]);
  expect(sheet.getCell(labels.indexOf("Внесення 1")+1,6).value).toBe(120.5);
  expect(sheet.getCell(labels.indexOf("Внесення 1 · Коментар")+1,6).value).toBe("Офис");
  expect(sheet.getCell(labels.indexOf("Всього бухгалтерія")+1,6).value).toBe(125);
  expect(values["Внесення 1"]).toEqual([null,null,null,null]);
});

it("exports a daily PDF without persisting historical amounts",async()=>{
 const response=await GET(new NextRequest(url+"/export?day="+day+"&format=pdf"),ctx);
 expect(response.status).toBe(200);expect(response.headers.get("content-type")).toBe("application/pdf");
 expect(Buffer.from(await response.arrayBuffer()).subarray(0,5).toString()).toBe("%PDF-");
 expect(mocks.write).not.toHaveBeenCalled();expect(amounts.collected).toBe("8040");
});

it("saves and exports the exact canteen form without changing other restaurants",async()=>{
 const body={restaurantId:restaurants[4].id,reportDate:day,version:null,note:"",amounts:{turnover:"10000",canteen_cash_1:"1234",canteen_cash_2:"500",canteen_card_1:"1000",canteen_card_2:"200",used_oil:"100",vlad_office:"123",glovo:"50",bolt:"20",canteen_kitchen_morning:"42",canteen_kitchen_evening:"43",canteen_corridor_morning:"44",canteen_corridor_evening:"45",canteen_purchase_kitchen:"50",canteen_purchase_ve:"20",canteen_freelance_staff:"10",canteen_stationery:"5",canteen_cartridge_refill:"4",canteen_household_purchase:"1",total:"1"}};
 expect((await POST(new NextRequest(url,{method:"POST",body:JSON.stringify(body)}),ctx)).status).toBe(200);
 expect(mocks.write).toHaveBeenLastCalledWith(expect.objectContaining({amounts:{...body.amounts,turnover:"3227.00",total:"1744.00"}}));
 expect((await POST(new NextRequest(url,{method:"POST",body:JSON.stringify({...body,restaurantId:restaurants[0].id})}),ctx)).status).toBe(422);
 expect((await POST(new NextRequest(url,{method:"POST",body:JSON.stringify({...body,amounts:{...body.amounts,service:"1"}})}),ctx)).status).toBe(422);
 expect((await POST(new NextRequest(url,{method:"POST",body:JSON.stringify({...body,amounts:{...body.amounts,cash_handed_over:"1"}})}),ctx)).status).toBe(422);
 const res=await GET(new NextRequest(url+"/export?day="+day+"&restaurant="+restaurants[4].id),ctx);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await res.arrayBuffer());
 const rows=wb.worksheets[0];expect(rows.rowCount).toBe(22);
 expect(Array.from({length:20},(_,i)=>rows.getCell(i+3,1).value)).toEqual(["Выторг","Наличные касса 1","Наличные касса 2","К/К касса 1","К/К касса 2","Масло","Влад офіс","Глово Б/н","Болт Б/н","закупка кухня","закупка В.Є.","фриланс персонал","канцтовары","заправка картриджа","закупка хозтовары","Утро счётчик кухня","Вечер счётчик кухня","Утро счётчик коридор","Вечер счётчик коридор","Всього"]);
 expect(rows.getCell(3,2).value).toBe(3227);
 expect(rows.getCell(22,2).value).toBe(1744);
});

it("saves typed banquet entries independently of payment totals",async()=>{
 const banquetPrepayments=[{kind:"future",amount:"15",banquetDate:"2027-01-02",note:"future"},{kind:"current",amount:"20",banquetDate:day,note:"current"},{kind:"cash",amount:"30",banquetDate:day,note:"cash"},{kind:"card_mono",amount:"40",banquetDate:day,note:"card"}];
 const response=await POST(new NextRequest(url,{method:"POST",body:JSON.stringify({restaurantId:restaurants[0].id,reportDate:day,version:1,amounts,note:"",banquetPrepayments})}),ctx);
 expect(response.status).toBe(200);
 expect(mocks.write).toHaveBeenLastCalledWith(expect.objectContaining({banquet_prepayments:banquetPrepayments,amounts:expect.objectContaining({total:"3635.00",collected:"3635.00"})}));
});

it("persists extra expense amount and comment independently and deducts once",async()=>{
 const payload={restaurantId:restaurants[0].id,reportDate:day,version:1,amounts:{turnover:"1000",extra_expense_1:"20"},note:"",expenseComments:{extra_expense_1:"Транспорт"}};
 expect((await POST(new NextRequest(url,{method:"POST",body:JSON.stringify(payload)}),ctx)).status).toBe(200);
 expect(mocks.write).toHaveBeenLastCalledWith(expect.objectContaining({amounts:expect.objectContaining({total:"980.00",collected:"980.00",extra_expense_1:"20"}),expense_comments:{extra_expense_1:"Транспорт"}}));
 expect((await POST(new NextRequest(url,{method:"POST",body:JSON.stringify({...payload,restaurantId:restaurants[4].id,amounts:{}})}),ctx)).status).toBe(422);
});

it("allows full collection accountants and HR editors to save an independent accounting report, blocks restaurant admins",async()=>{
 const body={reportDate:day,version:null,amounts:{accounting_entry_1:"12,50"},comments:{accounting_entry_1:"Офис"}};
 for(const role of ["owner","accountant","hr_editor","collection_editor"]){
 mocks.getSession.mockResolvedValue({id:"synthetic-user",organizationId:"synthetic-org",role,restaurantIds:restaurants.map(r=>r.id)});
 expect((await accountingPOST(new NextRequest(url+"/accounting",{method:"POST",body:JSON.stringify(body)}),ctx)).status).toBe(200);
 expect(mocks.write).toHaveBeenLastCalledWith(expect.objectContaining({organization_id:"synthetic-org",report_date:day,amounts:{accounting_entry_1:"12.50"},comments:{accounting_entry_1:"Офис"}}));
 }
 mocks.getSession.mockResolvedValue({id:"synthetic-user",organizationId:"synthetic-org",role:"restaurant_admin",restaurantIds:[restaurants[0].id]});
 expect((await accountingPOST(new NextRequest(url+"/accounting",{method:"POST",body:JSON.stringify(body)}),ctx)).status).toBe(403);
 expect((await GET(new NextRequest(url+"/export?day="+day+"&restaurant=accounting"),ctx)).status).toBe(403);
});
it("exports accounting alone as an independent report",async()=>{
 const res=await GET(new NextRequest(url+"/export?day="+day+"&restaurant=accounting"),ctx);
 expect(res.status).toBe(200);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await res.arrayBuffer());
 const sheet=wb.worksheets[0];
 expect(sheet.getRow(2).values).toEqual([undefined,"","Бухгалтерія"]);
 expect(sheet.rowCount).toBe(24);
 expect(sheet.getCell("B4").value).toBe(120.5);
 expect(sheet.getCell("B5").value).toBe("Офис");
 expect(sheet.getCell("B24").value).toBe(125);
});
