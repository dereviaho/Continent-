import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCollectionOnly } from "./hr-scope";
import { hrDirectoryStatus } from "./hr-employee-directory";
import type { HrEmployeeDirectoryRow } from "./hr-employee-directory.server";

export async function loadCollectionEmployeeDirectory(session: { role: string; organizationId: string; isDemoOrg: boolean }): Promise<HrEmployeeDirectoryRow[] | null> {
  if (session.role !== "owner" || session.isDemoOrg) return [];
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from("cash_collection_access")
      .select("grantee_id,enabled").eq("organization_id", session.organizationId);
    if (error) return null;
    const rows = await Promise.all((data ?? []).map(async grant => {
      const identity = await admin.auth.admin.getUserById(grant.grantee_id);
      if (identity.error) throw new Error("collection_directory_unavailable");
      const user = identity.data.user;
      if (!user || !isCollectionOnly(user.app_metadata)) return null;
      const name = user.app_metadata?.cc_display_name;
      return { id: grant.grantee_id, name: typeof name === "string" ? name : user.email ?? "—",
        email: user.email ?? null, enabled: grant.enabled, status: hrDirectoryStatus(grant.enabled,user,true) };
    }));
    return rows.filter((row): row is HrEmployeeDirectoryRow => row !== null).sort((a,b)=>a.name.localeCompare(b.name));
  } catch {
    return null;
  }
}
