import "server-only";
import {createAdminClient} from "@/lib/supabase/admin";
import {isMarketOnly} from "@/lib/hr-scope";
import type {HrEmployeeDirectoryRow} from "./hr-employee-directory.server";
export async function loadMarketEmployeeDirectory(session:{role:string;organizationId:string;isDemoOrg:boolean}):Promise<HrEmployeeDirectoryRow[]|null>{
 if(session.role!=="owner"||session.isDemoOrg)return [];
 try{
  const db=createAdminClient();
  const {data,error}=await db.from("market_buyer_access").select("grantee_id,display_name,enabled").eq("organization_id",session.organizationId);
  if(error)return null;
  const rows=await Promise.all((data??[]).map(async row=>{
   const identity=await db.auth.admin.getUserById(row.grantee_id);
   if(identity.error)throw new Error("market_directory_unavailable");
   if(!isMarketOnly(identity.data.user?.app_metadata))return null;
   const status=row.enabled?"active" as const:"disabled" as const;
   return {id:row.grantee_id,name:row.display_name,email:identity.data.user?.email??null,enabled:row.enabled,status};
  }));
  return rows.filter((row):row is NonNullable<typeof row>=>row!==null);
 }catch{return null;}
}
