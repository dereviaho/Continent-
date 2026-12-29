import {z} from "zod";
import {apiRoute,ApiError,dbError,parseJson} from "@/lib/api";
import {getProcurementAccess} from "@/lib/procurement-access";
import {createAdminClient} from "@/lib/supabase/admin";
const inputSchema=z.object({restaurantId:z.string().uuid(),catalogId:z.string().uuid(),row:z.number().int().positive(),hidden:z.boolean()}).strict();
export const POST=apiRoute({capability:"manageProcurement",rateLimit:{key:"procurement-visibility",limit:120,windowSec:300}},async(req,{session})=>{
 if(session.role!=="accountant"||!await getProcurementAccess())throw new ApiError(403,"forbidden");
 const input=await parseJson(req,inputSchema);
 const db=createAdminClient();
 const {data,error}=await db.rpc("procurement_set_row_visibility",{p_org:session.organizationId,p_restaurant:input.restaurantId,p_catalog:input.catalogId,p_row:input.row,p_hidden:input.hidden,p_actor:session.id});
 if(error)dbError(error);
 if(data!==true)throw new ApiError(404,"not_found");
 return {hidden:input.hidden};
});
