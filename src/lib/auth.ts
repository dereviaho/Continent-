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

/** Поточна сесія (перевірка JWT на сервері Supabase + профіль і роль з БД). */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from("users")
    .select("id, email, full_name, locale, is_active, organization_id, organizations!users_organization_id_fkey(name, is_demo), user_roles(role), restaurant_users(restaurant_id)")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || !profile.is_active) return null;
  const roles = (profile.user_roles ?? []) as { role: Role }[];
  const role = roles[0]?.role;
  if (!role) return null;
  const org = profile.organizations as unknown as { name: string; is_demo: boolean } | null;
  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name || profile.email,
    locale: (profile.locale as SessionUser["locale"]) ?? "uk",
    organizationId: profile.organization_id,
    organizationName: org?.name ?? "",
    isDemoOrg: org?.is_demo ?? false,
    role,
    restaurantIds: ((profile.restaurant_users ?? []) as { restaurant_id: string }[]).map((r) => r.restaurant_id),
  };
});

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
