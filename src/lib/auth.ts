import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { can, type Capability, type Role } from "@/lib/permissions";
import { isSupabaseConfigured } from "@/lib/env";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  locale: "uk" | "ru" | "en";
  organizationId: string;
  organizationName: string;
  isDemoOrg: boolean;
  role: Role;
  restaurantIds: string[]; // для restaurant_admin — призначені ресторани
}

export type SessionStatus = "ok" | "anonymous" | "no_access" | "inactive" | "no_role";

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Профіль, організація та роль користувача з БД.
 * no_access — профіль не вдалося прочитати (немає прав на таблиці / RLS / немає запису в users).
 */
export async function loadProfile(supabase: ServerSupabase, userId: string): Promise<{ status: SessionStatus; session: SessionUser | null }> {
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
  return loadProfile(supabase, user.id);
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
