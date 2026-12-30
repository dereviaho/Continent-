import { getProcurementAccess } from "@/lib/procurement-access";
import { apiRoute, ApiError, dbError, parseJson } from "@/lib/api";
import { procurementInput, procurementAdminEntryAllowed, validateEntries, type ProcurementRow } from "@/lib/procurement";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const POST=apiRoute({capability:"manageProcurement",rateLimit:{limit:120,windowSec:300,key:"procurement"}},async(req,{session})=>{
 if(!(await getProcurementAccess()))throw new ApiError(403,"forbidden");
 const body=await parseJson(req,procurementInput);
 if(session.role==="restaurant_admin"&&!session.restaurantIds.includes(body.restaurantId))throw new ApiError(403,"forbidden");
 const db=await createClient();
 const restricted=session.role==="restaurant_admin";
 if(restricted&&!procurementAdminEntryAllowed(body.entries))throw new ApiError(403,"forbidden");
 const restaurant=await db.from("restaurants").select("id").eq("organization_id",session.organizationId).eq("id",body.restaurantId).eq("is_archived",false).maybeSingle();
 if(restaurant.error)dbError(restaurant.error);
 if(!restaurant.data)throw new ApiError(404,"not_found");
 const catalog=await (restricted?createAdminClient():db).from("procurement_catalogs").select("rows").eq("organization_id",session.organizationId).eq("restaurant_id",body.restaurantId).eq("id",body.catalogId).maybeSingle();
 if(catalog.error)dbError(catalog.error);
 if(!catalog.data)throw new ApiError(404,"not_found");
 if(!validateEntries(catalog.data.rows as ProcurementRow[],body.entries))throw new ApiError(422,"validation_error");
 if(restricted){
  const {data,error}=await db.rpc("procurement_admin_save",{p_org:session.organizationId,p_restaurant:body.restaurantId,p_catalog:body.catalogId,p_day:body.day,p_version:body.version,p_entries:body.entries});
  if(error?.code==="42501")throw new ApiError(403,"forbidden");
  if(error?.message.includes("procurement_hidden_row"))throw new ApiError(409,"procurement_hidden_row");
  if(error?.message.includes("procurement_already_ordered"))throw new ApiError(409,"procurement_already_ordered");
  if(error?.code==="23505"||(!error&&data===null))throw new ApiError(409,"version_conflict");
  if(error)dbError(error);
  return {version:data};
 }
 const keys={organization_id:session.organizationId,restaurant_id:body.restaurantId,catalog_id:body.catalogId,order_date:body.day};
 const result=body.version===null?await db.from("procurement_orders").insert({...keys,entries:body.entries}).select("version").single():
  await db.from("procurement_orders").update({entries:body.entries}).match({...keys,version:body.version}).select("version").maybeSingle();
 if(result.error?.message.includes("procurement_hidden_row"))throw new ApiError(409,"procurement_hidden_row");
 if(result.error?.message.includes("procurement_already_ordered"))throw new ApiError(409,"procurement_already_ordered");
 if(result.error?.code==="23505"||(!result.error&&!result.data))throw new ApiError(409,"version_conflict");
 if(result.error)dbError(result.error);
 return result.data;
});
