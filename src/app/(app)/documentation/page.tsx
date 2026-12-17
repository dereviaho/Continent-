import { requireCapability } from "@/lib/auth";
import { notFound } from "next/navigation";
import { HrDocuments } from "./documents";

export default async function DocumentationPage() {
  const user = await requireCapability("viewHrPreview");
  if (user.isDemoOrg) notFound();
  return <HrDocuments locale={user.locale} canManage={user.role === "owner"} />;
}
