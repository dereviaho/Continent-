import {getCollectionAccess} from "@/lib/collection-access";
import {apiRoute,ApiError,dbError,parseJson} from "@/lib/api";
import {accountingCollectionAccess,accountingReportSchema} from "@/lib/cash-collection";
import {createClient} from "@/lib/supabase/server";

export const POST=apiRoute({capability:"manageCollection",rateLimit:{limit:120,windowSec:300,key:"accounting-collection"}},async(req,{session})=>{
 if(!accountingCollectionAccess(session.role,await getCollectionAccess()).edit)throw new ApiError(403,"forbidden");
 const body=await parseJson(req,accountingReportSchema);
 const db=await createClient();
 const values={amounts:body.amounts,comments:body.comments};
 const result=body.version===null
  ?await db.from("accounting_collection_reports").insert({organization_id:session.organizationId,report_date:body.reportDate,...values}).select("version,updated_at").single()
  :await db.from("accounting_collection_reports").update(values).eq("organization_id",session.organizationId).eq("report_date",body.reportDate).eq("version",body.version).select("version,updated_at").maybeSingle();
 if(result.error?.code==="23505"||(!result.error&&!result.data))throw new ApiError(409,"version_conflict");
 if(result.error)dbError(result.error);
 return result.data;
});
