import { getProcurementAccess } from "@/lib/procurement-access";
import { getCollectionAccess } from "@/lib/collection-access";
import { requireSession } from "@/lib/auth";
import { navForRole, can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { HrShell } from "@/components/layout/hr-shell";
import { AppShell } from "@/components/layout/app-shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  if(session.role==="market_buyer")return <HrShell>{children}</HrShell>;
  const [collection,procurement]=await Promise.all([getCollectionAccess(),getProcurementAccess()]);
  if (session.role === "collection_editor") return <HrShell collection={collection.view} collectionOnly>{children}</HrShell>;
  if (session.role === "hr_editor"){
    const db=await createClient();
    const {count}=collection.view?await db.from("collection_banquet_reminders").select("id",{count:"exact",head:true}).eq("organization_id",session.organizationId).eq("recipient_id",session.id).is("cancelled_at",null).is("read_at",null):{count:0};
    return <HrShell collection={collection.view} banquetUnread={count??0}>{children}</HrShell>;
  }
  const supabase = await createClient();
  const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", session.id).is("read_at", null);
  return (
    <AppShell
      nav={navForRole(session.role).filter((item) => (!session.isDemoOrg || item.key !== "documentation") && (item.key !== "collection" || collection.view) && (item.key !== "procurement" || procurement)).map(({ key, href, mobile }) => ({ key, href, mobile }))}
      user={{ name: session.fullName, role: session.role, org: session.organizationName }}
      unread={count ?? 0}
      isDemo={session.isDemoOrg}
      canUpload={can(session.role, "uploadInvoices")}
    >
      {children}
    </AppShell>
  );
}
