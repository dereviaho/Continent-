import { requireCapability } from "@/lib/auth";
import { notFound } from "next/navigation";
import { HrPreview } from "./preview";

export default async function DocumentationPage() {
  const user = await requireCapability("viewHrPreview");
  if (user.isDemoOrg) notFound();
  return <HrPreview locale={user.locale} />;
}
