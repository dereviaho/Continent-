import {randomBytes} from "node:crypto";
import {z} from "zod";
import {apiRoute,ApiError,parseJson} from "@/lib/api";
import {createAdminClient} from "@/lib/supabase/admin";
import {isMarketOnly} from "@/lib/hr-scope";
const schema=z.object({action:z.enum(["reset","enable","disable"]),confirmed:z.literal(true)}).strict();
export const POST=apiRoute<{id:string}>({capability:"manageEmployees",rateLimit:{key:"market-account-actions",limit:12,windowSec:300}},async(req,{session,params})=>{
 if(session.role!=="owner"||session.isDemoOrg)throw new ApiError(403,"forbidden");
 const id=z.uuid().parse(params.id),body=await parseJson(req,schema),db=createAdminClient();
 if(id===session.id)throw new ApiError(403,"forbidden");
 const keys={organization_id:session.organizationId,grantee_id:id};
 const grant=await db.from("market_buyer_access").select("enabled").match(keys).maybeSingle();
 if(grant.error||!grant.data)throw new ApiError(404,"not_found");
 const identity=await db.auth.admin.getUserById(id);
 if(identity.error||!isMarketOnly(identity.data.user?.app_metadata))throw new ApiError(409,"scope_mismatch");
 if(body.action==="reset"){
  if(!grant.data.enabled)throw new ApiError(409,"inactive");
  const password="A7!"+randomBytes(24).toString("base64url");
  const changed=await db.auth.admin.updateUserById(id,{password,email_confirm:true});
  if(changed.error)throw new ApiError(503,"internal_error");
  return Response.json({password},{headers:{"Cache-Control":"private, no-store, max-age=0"}});
 }
 const enabled=body.action==="enable";
 const changed=await db.from("market_buyer_access").update({enabled}).match(keys).select("enabled").single();
 if(changed.error)throw new ApiError(503,"internal_error");
 return {enabled:changed.data.enabled};
});
