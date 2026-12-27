import { notFound, redirect } from "next/navigation";
import { getProcurementAccess } from "@/lib/procurement-access";
import { requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { kyivDay,validInvoiceExportDay } from "@/lib/invoice-export-date";
import { PageHeader } from "@/components/common";
import { ProcurementForm } from "@/components/procurement/procurement-form";
import type { ProcurementCatalog, ProcurementOrder } from "@/lib/procurement";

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
 const [catalogs,orders]=chosen?await Promise.all([
  db.from("procurement_catalogs").select("id,position,title,rows").eq("organization_id",session.organizationId).eq("restaurant_id",chosen.id).order("position"),
  db.from("procurement_orders").select("catalog_id,entries,version").eq("organization_id",session.organizationId).eq("restaurant_id",chosen.id).eq("order_date",day)
 ]):[{data:[],error:null},{data:[],error:null}];
 if(catalogs.error||orders.error)return <p role="alert">{t("common.error")}</p>;
 return <div className="space-y-4"><PageHeader title={t("nav.procurement")} subtitle={chosen?.name}/>
 {chosen?<ProcurementForm key={chosen.id+day} restaurants={restaurants} restaurantId={chosen.id} day={day} catalogs={(catalogs.data??[]) as ProcurementCatalog[]} orders={(orders.data??[]) as ProcurementOrder[]}/>:<p>{t("common.noData")}</p>}
 </div>;
}
