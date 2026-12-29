import {randomBytes} from "node:crypto";
import {z} from "zod";
import {apiRoute,ApiError,parseJson} from "@/lib/api";
import {createAdminClient} from "@/lib/supabase/admin";
const schema=z.object({name:z.string().trim().min(1).max(150),email:z.string().trim().toLowerCase().email().max(200)}).strict();
export const POST=apiRoute({capability:"manageEmployees",rateLimit:{key:"market-account",limit:10,windowSec:300}},async(req,{session})=>{
 if(session.role!=="owner"||session.isDemoOrg)throw new ApiError(403,"forbidden");
 const body=await parseJson(req,schema),db=createAdminClient();
 const password="A7!"+randomBytes(24).toString("base64url");
 const created=await db.auth.admin.createUser({email:body.email,password,email_confirm:true,app_metadata:{cc_scope:"market_only"}});
 if(created.error||!created.data.user)throw new ApiError(422,"account_create_failed");
 const id=created.data.user.id;
 const result=await db.from("market_buyer_access").insert({grantee_id:id,organization_id:session.organizationId,display_name:body.name});
 if(result.error){await db.auth.admin.deleteUser(id);throw new ApiError(503,"internal_error");}
 return Response.json({password},{headers:{"Cache-Control":"private, no-store, max-age=0"}});
});
