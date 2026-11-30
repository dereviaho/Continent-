import { requireSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ManagerDashboard } from "@/components/dashboard/manager";
import { StaffHome } from "@/components/dashboard/staff";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const session = await requireSession();
  const sp = await searchParams;
  if (can(session.role, "viewAnalytics")) return <ManagerDashboard session={session} denied={sp.denied === "1"} />;
  return <StaffHome session={session} />;
}
