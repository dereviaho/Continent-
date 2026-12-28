import "server-only";
import { createClient } from "@/lib/supabase/server";
import { receiptProgress,type ProcurementRequest,type ReceiptObservation } from "./procurement-receipts";
type Db=Awaited<ReturnType<typeof createClient>>;

export async function loadProcurementReceipts(db:Db,organizationId:string,restaurantId:string,day:string) {
 const requests:ProcurementRequest[]=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await db.from("procurement_requests").select("order_date,ordered_at,ordered_by,lines")
   .eq("organization_id",organizationId).eq("restaurant_id",restaurantId).order("order_date").range(offset,offset+499);
  if(error)throw new Error("Could not load procurement requests");
  requests.push(...(data??[]) as ProcurementRequest[]);
  if((data??[]).length<500)break;
 }
 const request=requests.find(r=>r.order_date===day)??null;
 if(!request)return {request,progress:{},error:false};
 const lines:ReceiptObservation[]=[];
 // Only invoices for this restaurant and after the earliest marked request can count.
 const from=requests.reduce((min,r)=>r.order_date<min?r.order_date:min,request.order_date);
 const earliest=requests.reduce((min,r)=>Date.parse(r.ordered_at)<Date.parse(min)?r.ordered_at:min,request.ordered_at);
 for(let offset=0;;offset+=500){
  const {data,error}=await db.from("invoice_items").select("id,invoice_id,profit_code,profit_code_set,products(profit_code),quantity,unit,invoices!inner(supplier_id,invoice_date,created_at,status,math_issues)")
   .eq("organization_id",organizationId).eq("invoices.organization_id",organizationId).eq("invoices.restaurant_id",restaurantId).eq("invoices.status","confirmed")
   .gte("invoices.invoice_date",from).gte("invoices.created_at",earliest).order("id").range(offset,offset+499);
  if(error)return {request,progress:{},error:true};
  lines.push(...(data??[]) as unknown as ReceiptObservation[]);
  if((data??[]).length<500)break;
 }
 return {request,progress:receiptProgress(requests,lines,day),error:false};
}
