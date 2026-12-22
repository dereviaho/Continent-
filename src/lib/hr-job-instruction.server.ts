import "server-only";
import { createAdminClient } from "./supabase/admin";
import { isHrJobRole, type HrJobTemplate } from "./hr-job-instruction";

// Call only after the existing Documentation capability check.
export async function loadHrJobTemplates(organizationId: string): Promise<HrJobTemplate[]> {
  const { data, error } = await createAdminClient().from("hr_job_templates")
    .select("role_key,title,paragraphs").eq("organization_id", organizationId);
  if (error) throw new Error("HR job templates unavailable");
  return (data ?? []).filter((row): row is HrJobTemplate =>
    isHrJobRole(row.role_key) && typeof row.title === "string" &&
    Array.isArray(row.paragraphs) && row.paragraphs.every((p: unknown) => typeof p === "string"));
}
