import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { can, type Capability, type Role } from "@/lib/permissions";
import { isSupabaseConfigured } from "@/lib/env";
import { isHrOnly, isCollectionOnly, isMarketOnly } from "@/lib/hr-scope";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  locale: "uk" | "ru" | "en";
  organizationId: string;
  organizationName: string;
  isDemoOrg: boolean;
  role: Role;
  hrOwnerId?: string;
  restaurantIds: string[]; // для restaurant_admin — призначені ресторани
}

export type SessionStatus = "ok" | "anonymous" | "no_access" | "inactive" | "no_role";

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Профіль, організація та роль користувача з БД.
 * no_access — профіль не вдалося прочитати (немає прав на таблиці / RLS / немає запису в users).
 */
export async function loadProfile(supabase: ServerSupabase, userId: string, authUser?: { email?: string; app_metadata?: Record<string, unknown> }): Promise<{ status: SessionStatus; session: SessionUser | null }> {
  if (isMarketOnly(authUser?.app_metadata)) {
    const {data:access,error}=await supabase.from("market_buyer_access").select("organization_id,display_name").eq("grantee_id",userId).eq("enabled",true).maybeSingle();
    if(error||!access)return {status:"no_access",session:null};
    return {status:"ok",session:{id:userId,email:authUser?.email??"",fullName:access.display_name,locale:"uk",organizationId:access.organization_id,organizationName:"Continent Control",isDemoOrg:false,role:"market_buyer",restaurantIds:[]}};
  }
  if (isCollectionOnly(authUser?.app_metadata)) {
    const { data: access, error } = await supabase.from("cash_collection_access")
      .select("organization_id").eq("grantee_id", userId).eq("enabled", true).maybeSingle();
    if (error || !access) return { status: "no_access", session: null };
    const name = authUser?.app_metadata?.cc_display_name;
    return { status: "ok", session: { id: userId, email: authUser?.email ?? "",
      fullName: typeof name === "string" ? name : authUser?.email ?? "",
      locale: "uk", organizationId: access.organization_id, organizationName: "Continent Control",
      isDemoOrg: false, role: "collection_editor", restaurantIds: [] } };
  }
  if (isHrOnly(authUser?.app_metadata)) {
    const { data: access, error } = await supabase.from("hr_document_access")
      .select("organization_id,owner_id,display_name").eq("grantee_id", userId).eq("enabled", true).maybeSingle();
    if (error || !access) return { status: "no_access", session: null };
    return { status: "ok", session: { id: userId, email: authUser?.email ?? "", fullName: access.display_name,
      locale: "uk", organizationId: access.organization_id, organizationName: "Continent Control",
      isDemoOrg: false, role: "hr_editor", hrOwnerId: access.owner_id, restaurantIds: [] } };
  }
  const { data: profile, error } = await supabase
    .from("users")
    .select("id, email, full_name, locale, is_active, organization_id, organizations!users_organization_id_fkey(name, is_demo), user_roles(role), restaurant_users(restaurant_id)")
    .eq("id", userId)
    .maybeSingle();
  if (error || !profile) {
    console.error("[auth] profile unavailable", { userId, code: error?.code ?? "no_profile_row", message: error?.message });
    return { status: "no_access", session: null };
  }
  if (!profile.is_active) return { status: "inactive", session: null };
  const role = ((profile.user_roles ?? []) as { role: Role }[])[0]?.role;
  if (!role) {
    console.error("[auth] user has no role", { userId });
    return { status: "no_role", session: null };
  }
  const org = profile.organizations as unknown as { name: string; is_demo: boolean } | null;
  let hrOwnerId: string | undefined;
  if (role === "owner" && !org?.is_demo) {
    const { data: shared, error: scopeError } = await supabase.from("hr_coowner_access")
      .select("owner_id").eq("grantee_id", userId).eq("organization_id", profile.organization_id).maybeSingle();
    if (scopeError) {
      console.error("[auth] HR owner scope unavailable", { code: scopeError.code });
      return { status: "no_access", session: null };
    }
    hrOwnerId = shared?.owner_id;
  }
  return {
    status: "ok",
    session: {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name || profile.email,
      locale: (profile.locale as SessionUser["locale"]) ?? "uk",
      organizationId: profile.organization_id,
      organizationName: org?.name ?? "",
      isDemoOrg: org?.is_demo ?? false,
      role,
      hrOwnerId,
      restaurantIds: ((profile.restaurant_users ?? []) as { restaurant_id: string }[]).map((r) => r.restaurant_id),
    },
  };
}

/** Стан сесії: чи виконано вхід і чи доступний профіль (перевірка JWT на сервері Supabase). */
export const getSessionState = cache(async (): Promise<{ status: SessionStatus; session: SessionUser | null }> => {
  if (!isSupabaseConfigured()) return { status: "anonymous", session: null };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { status: "anonymous", session: null };
  return loadProfile(supabase, user.id, user);
});

/** Поточна сесія або null. */
export async function getSession(): Promise<SessionUser | null> {
  return (await getSessionState()).session;
}

/** Для сторінок: вимагає вхід, інакше — на сторінку входу. */
export async function requireSession(): Promise<SessionUser> {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

/** Для сторінок: вимагає право; без нього — на головну. */
export async function requireCapability(capability: Capability): Promise<SessionUser> {
  const s = await requireSession();
  if (!can(s.role, capability)) redirect("/?denied=1");
  return s;
}
