import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env, isSupabaseConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, enforceRateLimit, errorResponse, ApiError } from "@/lib/api";
import { DEFAULT_NOTIFY_PREFS } from "@/lib/password";
import { seedDemo, RESTAURANTS } from "@/lib/demo/seed";

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("bootstrap"),
    token: z.string().min(1),
    organization_name: z.string().trim().min(1).max(200),
    owner_name: z.string().trim().min(1).max(200),
    owner_email: z.string().trim().toLowerCase().email(),
    owner_password: z.string().min(10).max(200),
    create_restaurants: z.boolean().default(true),
  }),
  z.object({ action: z.literal("seed_demo"), token: z.string().min(1) }),
]);

function tokenOk(token: string) {
  if (!env.setupToken) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(env.setupToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Первинне налаштування без командного рядка:
 *  - bootstrap: створює робочу організацію, 5 ресторанів і обліковий запис керівника (лише якщо організацій ще немає);
 *  - seed_demo: заповнює ДЕМО-середовище тестовими даними (лише NEXT_PUBLIC_DEMO_MODE=true).
 * Захищено SETUP_TOKEN (секрет на сервері).
 */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    if (!isSupabaseConfigured() || !env.serviceRoleKey) throw new ApiError(503, "supabase_not_configured");
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
    await enforceRateLimit(`setup:${ip}`, 10, 600);
    const body = schema.parse(await req.json().catch(() => ({})));
    if (!tokenOk(body.token)) throw new ApiError(403, "invalid_token");
    const admin = createAdminClient();

    if (body.action === "seed_demo") {
      if (!env.demoMode || !env.demoPassword) throw new ApiError(403, "demo_mode_disabled");
      const res = await seedDemo({ url: env.supabaseUrl, anonKey: env.supabaseAnonKey, serviceRoleKey: env.serviceRoleKey, password: env.demoPassword });
      return NextResponse.json({ ok: true, ...res });
    }

    const { count } = await admin.from("organizations").select("id", { count: "exact", head: true }).eq("is_demo", false);
    if ((count ?? 0) > 0) throw new ApiError(409, "already_initialized");
    const { data: org, error } = await admin.from("organizations").insert({ name: body.organization_name, is_demo: false }).select("id").single();
    if (error || !org) throw new ApiError(500, "internal_error");
    if (body.create_restaurants) {
      await admin.from("restaurants").insert(RESTAURANTS.map((name, i) => ({ organization_id: org.id, name, sort_order: i })));
    }
    const { data: au, error: authErr } = await admin.auth.admin.createUser({ email: body.owner_email, password: body.owner_password, email_confirm: true });
    if (authErr || !au.user) {
      await admin.from("organizations").delete().eq("id", org.id);
      throw new ApiError(409, "email_exists");
    }
    await admin.from("users").insert({ id: au.user.id, organization_id: org.id, email: body.owner_email, full_name: body.owner_name, notify_prefs: DEFAULT_NOTIFY_PREFS.owner });
    await admin.from("user_roles").insert({ user_id: au.user.id, organization_id: org.id, role: "owner" });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
