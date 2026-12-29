import "server-only";
import {cache} from "react";
import {getSession} from "@/lib/auth";
import {createClient} from "@/lib/supabase/server";
import {collectionPermissions} from "@/lib/cash-collection";

export const getCollectionAccess=cache(async()=>{
  const session=await getSession();
  if(!session)return {view:false,edit:false};
  if(session.role==="owner"||session.role==="restaurant_admin")return collectionPermissions(session.role,null);
  const db=await createClient();
  const {data,error}=await db.from("cash_collection_access").select("can_edit").eq("organization_id",session.organizationId).eq("grantee_id",session.id).eq("enabled",true).maybeSingle();
  return collectionPermissions(session.role,error?null:data);
});
