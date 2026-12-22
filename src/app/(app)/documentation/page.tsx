import { requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getHrRestaurantOwner } from "@/lib/hr-restaurant-scope.server";
import { notFound } from "next/navigation";
import { loadHrJobTemplates } from "@/lib/hr-job-instruction.server";
import { HrDocuments } from "./documents";

export default async function DocumentationPage() {
  const user = await requireCapability("viewHrPreview");
  if (user.isDemoOrg) notFound();
  if (user.role === "restaurant_admin" && !await getHrRestaurantOwner(await createClient(), user)) notFound();
  const jobTemplates = await loadHrJobTemplates(user.organizationId).catch(() => []);
  return <HrDocuments jobTemplates={jobTemplates} locale={user.locale} canManage={user.role === "owner"} restaurantScoped={user.role === "restaurant_admin"} />;
}
