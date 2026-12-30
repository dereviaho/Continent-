import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getProcurementAccess } from "@/lib/procurement-access";
import { requireCapability } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { kyivDay,validInvoiceExportDay } from "@/lib/invoice-export-date";
import { PageHeader } from "@/components/common";
import { ProcurementForm } from "@/components/procurement/procurement-form";
import { loadProcurementReceipts } from "@/lib/procurement-receipt-data";
import type { ProcurementRequest,RequestProgress } from "@/lib/procurement-receipts";
import { loadProcurementSuppliers,loadProcurementObservations } from "@/lib/procurement-supplier-data";
import { analyzeProcurementSuppliers,type SupplierAnalysis } from "@/lib/procurement-supplier-analysis";
import { procurementAdminCatalogs,procurementAdminOrders,type ProcurementCatalog,type ProcurementOrder,type ProcurementSupplier } from "@/lib/procurement";

export default async function ProcurementPage({searchParams}:{searchParams:Promise<{restaurant?:string;day?:string}>}){
 const session=await requireCapability("manageProcurement");
 if(!(await getProcurementAccess()))redirect("/?denied=1");
 const [q,db,{t}]=await Promise.all([searchParams,createClient(),getT()]);
 const day=q.day&&validInvoiceExportDay(q.day)?q.day:kyivDay();
 const directory=await db.from("restaurants").select("id,name").eq("organization_id",session.organizationId).eq("is_archived",false).order("sort_order").order("name");
 if(directory.error)return <p role="alert">{t("common.error")}</p>;
 const restaurants=(directory.data??[]).filter(r=>session.role!=="restaurant_admin"||session.restaurantIds.includes(r.id));
 const chosen=q.restaurant?restaurants.find(r=>r.id===q.restaurant):restaurants.find(r=>r.name.toLowerCase().includes("happy"))??restaurants[0];
 if(q.restaurant&&!chosen)notFound();
 const restricted=session.role==="restaurant_admin";
 // The selector is already scoped by active session, grant, organisation and restaurant.
 const readDb=restricted?createAdminClient():db;
 const [catalogs,orders]=chosen?await Promise.all([
  readDb.from("procurement_catalogs").select("id,position,title,rows").eq("organization_id",session.organizationId).eq("restaurant_id",chosen.id).order("position"),
  readDb.from("procurement_orders").select("catalog_id,entries,version").eq("organization_id",session.organizationId).eq("restaurant_id",chosen.id).eq("order_date",day)
 ]):[{data:[],error:null},{data:[],error:null}];
 if(catalogs.error||orders.error)return <p role="alert">{t("common.error")}</p>;
 const listings=(catalogs.data??[]) as ProcurementCatalog[];
 let request:ProcurementRequest|null=null,progress:RequestProgress={},receiptError=false,canMarkOrdered=false;
 if(chosen&&listings.length){
  try{const result=await loadProcurementReceipts(readDb,session.organizationId,chosen.id,day);request=result.request;progress=result.progress;receiptError=result.error;}catch{receiptError=true;}
  if(session.role==="accountant"){
   const grant=await db.from("procurement_access").select("can_mark_ordered").eq("organization_id",session.organizationId).eq("grantee_id",session.id).maybeSingle();
   canMarkOrdered=!grant.error&&!!grant.data?.can_mark_ordered;
  }
 }
 let suppliers:ProcurementSupplier[]=[],analysis:SupplierAnalysis={},supplierError=false,historyError=false;
 if(!restricted&&chosen&&listings.length){
  try{suppliers=await loadProcurementSuppliers(db,session.organizationId,chosen.id,day);}catch{supplierError=true;}
  if(!supplierError){
   try{analysis=analyzeProcurementSuppliers(listings,suppliers,await loadProcurementObservations(db,session.organizationId,chosen.id,day));}catch{historyError=true;}
  }
 }
 return <div className="space-y-4"><PageHeader title={t("nav.procurement")} subtitle={chosen?.name} actions={session.role!=="restaurant_admin"?<Link href={"/market-procurement?day="+day} className="rounded-xl bg-graphite px-3 py-2 text-sm text-white">Л — закупівля за готівку</Link>:undefined}/>
 {chosen?<ProcurementForm key={chosen.id+day} restaurants={restaurants} restaurantId={chosen.id} day={day} catalogs={restricted?procurementAdminCatalogs(listings):listings} request={restricted&&request?{...request,ordered_by:"",lines:[]}:request} progress={progress} receiptError={receiptError} canMarkOrdered={canMarkOrdered} canExportAll={session.role!=="restaurant_admin"} suppliers={suppliers} analysis={analysis} supplierError={supplierError} historyError={historyError} restricted={restricted} orders={restricted?procurementAdminOrders((orders.data??[]) as ProcurementOrder[]):(orders.data??[]) as ProcurementOrder[]}/>:<p>{t("common.noData")}</p>}
 </div>;
}
