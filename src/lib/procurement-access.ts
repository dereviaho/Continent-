import "server-only";
import { cache } from "react";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const getProcurementAccess=cache(async()=>{
 const session=await getSession();
 if(!session||!can(session.role,"manageProcurement"))return false;
 const db=await createClient();
 const {data,error}=await db.from("procurement_access").select("grantee_id").eq("organization_id",session.organizationId).eq("grantee_id",session.id).maybeSingle();
 return !error&&!!data;
});
