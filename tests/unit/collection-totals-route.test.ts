import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/collection/route";
import { GET } from "@/app/api/collection/export/route";

const mocks=vi.hoisted(()=>({from:vi.fn(),write:vi.fn(),getSession:vi.fn(),access:vi.fn()}));
vi.mock("@/lib/auth",()=>({getSession:mocks.getSession}));
vi.mock("@/lib/collection-access",()=>({getCollectionAccess:mocks.access}));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>({from:mocks.from})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({from:mocks.from,rpc:async()=>({data:true})})}));

const names=["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho","Їдальня №1"];
const restaurants=names.map((name,i)=>({id:"00000000-0000-4000-8000-00000000000"+(i+1),name}));
const day="2026-12-24";
const amounts={turnover:"10000",service:"1000",minibar:"500",nanny:"100",taxi:"100",turnover_subtotal:"999",total:"999",expenses:"999",collected:"8040",cash_fop:"5000",mono_tov_hall2:"999",mono_fop_hall2:"999",gardener:"50",freelance_worker:"30",freelance_waiter:"20",cash_issued_yb:"40",purchase:"60",household_purchase:"20"};
const ctx={params:Promise.resolve({})};
const url="https://example.test/api/collection";

beforeEach(()=>{
  vi.clearAllMocks();
  mocks.access.mockResolvedValue({view:true,edit:true});
  mocks.getSession.mockResolvedValue({id:"synthetic-user",organizationId:"synthetic-org",role:"owner",restaurantIds:restaurants.map(r=>r.id)});
  mocks.from.mockImplementation((table:string)=>{
    let selected:string|undefined;
    const result=()=>table==="restaurants"?restaurants.filter(r=>!selected||r.id===selected):restaurants.map(r=>({restaurant_id:r.id,amounts,note:"",banquet_prepayments:[],version:1,report_date:day}));
    const q={
      select:()=>q,order:()=>q,in:()=>q,
      eq:(key:string,value:string)=>{if(key==="id")selected=value;return q;},
      then:(resolve:(v:unknown)=>void)=>resolve({data:result(),error:null}),
      maybeSingle:async()=>({data:table==="restaurants"?result()[0]:{version:2,updated_at:"synthetic"},error:null}),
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
    expect(mocks.write).toHaveBeenLastCalledWith(expect.objectContaining({amounts:{...amounts,turnover_subtotal:"9000.00",total:"3680.00",expenses:"999"}}));
  }
  mocks.access.mockResolvedValue({view:true,edit:false});
  expect((await POST(new NextRequest(url,{method:"POST",body:JSON.stringify({restaurantId:restaurants[0].id,reportDate:day,version:1,amounts,note:""})}),ctx)).status).toBe(403);
  expect(mocks.write).toHaveBeenCalledTimes(2);
});

it("exports calculated numeric totals for each restaurant and preserves actual collected cash",async()=>{
  const res=await GET(new NextRequest(url+"/export?day="+day),ctx);
  expect(res.status).toBe(200);
  const wb=new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  const sheet=wb.worksheets[0];
  const values:Record<string,unknown[]>={};
  sheet.eachRow(row=>{const label=row.getCell(1).value;if(typeof label==="string")values[label]=restaurants.map((_,i)=>row.getCell(i+2).value);});
  expect(sheet.getCell("A5").value).toBe("Всього");
  expect(Array.from({length:11},(_,i)=>sheet.getCell(i+6,1).value)).toEqual(["Готівка ТОВ","к/к ТОВ","МОНО ТОВ","Безнал ТОВ","Готівка ФОП","к/к ФОП","МОНО ФОП","Безнал ФОП","Болт доставка","Глово доставка","Міні бар"]);
  expect(restaurants.map((_,i)=>sheet.getCell(5,i+2).value)).toEqual([9000,9000,9000,9000,9000]);
  expect(values["Всього"]).toEqual([3680,3680,3580,3580,3580]);
  expect(values["МОНО ТОВ 2-й зал"]).toBeUndefined();
  expect(values["МОНО ФОП 2-й зал"]).toBeUndefined();
  expect(values["Садівник"]).toEqual([50,50,50,50,50]);
  expect(values["Госптовари"]).toEqual([20,20,20,20,20]);
  expect(values["Витрати"]).toEqual([999,999,999,999,999]);
  expect(values["Здано"]).toEqual([8040,8040,8040,8040,8040]);
});
