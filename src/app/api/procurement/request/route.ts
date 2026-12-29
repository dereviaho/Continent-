import {z} from "zod";
import {apiRoute,ApiError,dbError,parseJson} from "@/lib/api";
import {getProcurementAccess} from "@/lib/procurement-access";
import {createClient} from "@/lib/supabase/server";
import {validInvoiceExportDay} from "@/lib/invoice-export-date";

const mark=z.object({restaurantId:z.string().uuid(),day:z.string().refine(validInvoiceExportDay),versions:z.record(z.string().uuid(),z.number().int().positive())}).strict();
export const POST=apiRoute({capability:"manageProcurement"},async(req,{session})=>{
 if(!(await getProcurementAccess())||session.role!=="accountant")throw new ApiError(403,"forbidden");
 const body=await parseJson(req,mark),db=await createClient();
 const grant=await db.from("procurement_access").select("can_mark_ordered").eq("organization_id",session.organizationId).eq("grantee_id",session.id).maybeSingle();
 if(grant.error)dbError(grant.error);
 if(!grant.data?.can_mark_ordered)throw new ApiError(403,"forbidden");
 const restaurant=await db.from("restaurants").select("id").eq("organization_id",session.organizationId).eq("id",body.restaurantId).eq("is_archived",false).maybeSingle();
 if(restaurant.error)dbError(restaurant.error);if(!restaurant.data)throw new ApiError(404,"not_found");
 const {data,error}=await db.from("procurement_requests").insert({organization_id:session.organizationId,restaurant_id:body.restaurantId,order_date:body.day,versions:body.versions}).select("order_date,ordered_at,ordered_by,lines").single();
 if(error?.code==="23505")throw new ApiError(409,"procurement_already_ordered");
 if(error?.message.includes("procurement_method_required"))throw new ApiError(422,"procurement_method_required");
 if(error?.message.includes("procurement_empty"))throw new ApiError(422,"procurement_empty");
 if(error)dbError(error);
 return data;
});
