import {z} from "zod";
import {apiRoute,ApiError,dbError,parseJson} from "@/lib/api";
import {getCollectionAccess} from "@/lib/collection-access";
import {createClient} from "@/lib/supabase/server";
export const PATCH=apiRoute({capability:"manageCollection",rateLimit:{key:"banquet-reminder-read",limit:100,windowSec:300}},async(req,{session})=>{
 if(!(await getCollectionAccess()).view)throw new ApiError(403,"forbidden");
 const {id}=await parseJson(req,z.object({id:z.string().uuid()}).strict());
 const db=await createClient();
 const {data,error}=await db.from("collection_banquet_reminders").update({read_at:new Date().toISOString()}).eq("id",id).eq("organization_id",session.organizationId).eq("recipient_id",session.id).is("cancelled_at",null).select("id").maybeSingle();
 if(error)dbError(error);
 if(!data)throw new ApiError(404,"not_found");
 return {ok:true};
});
