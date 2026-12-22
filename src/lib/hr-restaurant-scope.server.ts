import "server-only";
import type { SessionUser } from "@/lib/auth";
import type { createClient } from "@/lib/supabase/server";

/** The user's current database assignments, not a client-supplied restaurant. */
export async function getHrRestaurantOwner(db: Awaited<ReturnType<typeof createClient>>, session: SessionUser) {
  if (session.role !== "restaurant_admin" || session.isDemoOrg || !session.restaurantIds.length) return null;
  const { data, error } = await db.from("hr_restaurant_workspaces").select("owner_id")
    .eq("organization_id", session.organizationId).maybeSingle();
  if (error) throw error;
  return typeof data?.owner_id === "string" ? data.owner_id : null;
}
