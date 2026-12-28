import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ProcurementSupplier } from "./procurement";
import type { PurchaseObservation } from "./procurement-supplier-analysis";

type Db=Awaited<ReturnType<typeof createClient>>;
export async function loadProcurementSuppliers(db:Db,organizationId:string):Promise<ProcurementSupplier[]> {
 const suppliers:ProcurementSupplier[]=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await db.from("suppliers").select("id,name,is_archived,edrpou").eq("organization_id",organizationId).order("id").range(offset,offset+499);
  if(error)throw new Error("Could not load procurement suppliers");
  suppliers.push(...(data??[]));
  if((data??[]).length<500)break;
 }
 return suppliers.sort((a,b)=>a.name.localeCompare(b.name,"uk")||a.id.localeCompare(b.id));
}
export async function loadProcurementObservations(db:Db,organizationId:string,restaurantId:string,day:string,allHistory=false):Promise<PurchaseObservation[]> {
 const date=new Date(day+"T00:00:00Z");date.setUTCDate(date.getUTCDate()-89);
 const from=allHistory?"2000-01-01":date.toISOString().slice(0,10);
 const rows:PurchaseObservation[]=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await db.from("invoice_items").select("invoice_id,profit_code,profit_code_set,products(profit_code),quantity,unit,unit_price,line_total,package_size,package_unit,discount_amount,discount_percent,vat_rate,invoices!inner(supplier_id,invoice_date,confirmed_at,prices_include_vat,vat_amount,vat_rate,discount_amount,discount_percent,math_issues,currency,status)")
   .eq("organization_id",organizationId).eq("invoices.organization_id",organizationId).eq("invoices.restaurant_id",restaurantId)
   .eq("invoices.status","confirmed").gte("invoices.invoice_date",from).lte("invoices.invoice_date",day).order("id").range(offset,offset+499);
  if(error)throw new Error("Could not load purchase history");
  rows.push(...(data??[]) as unknown as PurchaseObservation[]);
  if((data??[]).length<500)break;
 }
 return rows;
}
