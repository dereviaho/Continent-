import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { hrDirectoryStatus } from "./hr-employee-directory";

export type HrEmployeeDirectoryRow = {
  id: string; name: string; email: string | null; enabled: boolean; status: ReturnType<typeof hrDirectoryStatus>;
};

export async function loadHrEmployeeDirectory(session: { role: string; id: string; organizationId: string; hrOwnerId?: string }): Promise<HrEmployeeDirectoryRow[] | null> {
  if (session.role !== "owner") return [];
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from("hr_document_access")
      .select("grantee_id,display_name,enabled").eq("organization_id", session.organizationId)
      .eq("owner_id", session.hrOwnerId ?? session.id).order("display_name");
    if (error) return null;
    return await Promise.all((data ?? []).map(async (grant) => {
      const identity = await admin.auth.admin.getUserById(grant.grantee_id);
      const user = identity.error ? null : identity.data.user;
      return { id: grant.grantee_id, name: grant.display_name, email: user?.email ?? null,
        enabled: grant.enabled, status: hrDirectoryStatus(grant.enabled, user) };
    }));
  } catch {
    return null;
  }
}
