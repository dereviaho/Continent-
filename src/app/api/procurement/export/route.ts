import { getProcurementAccess } from "@/lib/procurement-access";
import { apiRoute, ApiError, dbError } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { validInvoiceExportDay } from "@/lib/invoice-export-date";
import { groupProcurement, type ProcurementCatalog,type ProcurementOrder } from "@/lib/procurement";
import { loadProcurementSuppliers } from "@/lib/procurement-supplier-data";
import { procurementPdf } from "@/lib/procurement-pdf";
import { z } from "zod";

export const runtime="nodejs";
export const GET=apiRoute({capability:"manageProcurement"},async(req,{session})=>{
 if(!(await getProcurementAccess()))throw new ApiError(403,"forbidden");
 const params=new URL(req.url).searchParams;
 const restaurantId=params.get("restaurant")??"",day=params.get("day")??"";
 if(!z.string().uuid().safeParse(restaurantId).success||!validInvoiceExportDay(day))throw new ApiError(422,"validation_error");
 if(session.role==="restaurant_admin"&&!session.restaurantIds.includes(restaurantId))throw new ApiError(403,"forbidden");
 const db=await createClient();
 const [restaurant,catalogs,orders]=await Promise.all([
  db.from("restaurants").select("name").eq("id",restaurantId).eq("organization_id",session.organizationId).eq("is_archived",false).maybeSingle(),
  db.from("procurement_catalogs").select("id,position,title,rows").eq("organization_id",session.organizationId).eq("restaurant_id",restaurantId).order("position"),
  db.from("procurement_orders").select("catalog_id,entries,version").eq("organization_id",session.organizationId).eq("restaurant_id",restaurantId).eq("order_date",day)
 ]);
 if(restaurant.error)dbError(restaurant.error);
 if(catalogs.error)dbError(catalogs.error);
 if(orders.error)dbError(orders.error);
 if(!restaurant.data)throw new ApiError(404,"not_found");
 const suppliers=await loadProcurementSuppliers(db,session.organizationId);
 let groups:ReturnType<typeof groupProcurement>;
 try{groups=groupProcurement(catalogs.data as ProcurementCatalog[],orders.data as ProcurementOrder[],suppliers);}
 catch{throw new ApiError(422,"procurement_supplier_unavailable");}
 if(!groups.length)throw new ApiError(422,"procurement_empty");
 const pdf=await procurementPdf(restaurant.data.name,day,groups);
 return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="procurement-'+day+'.pdf"',"Cache-Control":"private, no-store"}});
});
