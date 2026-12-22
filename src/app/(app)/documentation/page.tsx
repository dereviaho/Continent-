import { requireCapability } from "@/lib/auth";
import { notFound } from "next/navigation";
import { loadHrJobTemplates } from "@/lib/hr-job-instruction.server";
import { HrDocuments } from "./documents";

export default async function DocumentationPage() {
  const user = await requireCapability("viewHrPreview");
  if (user.isDemoOrg) notFound();
  const jobTemplates = await loadHrJobTemplates(user.organizationId).catch(() => []);
  return <HrDocuments jobTemplates={jobTemplates} locale={user.locale} canManage={user.role === "owner"} />;
}
