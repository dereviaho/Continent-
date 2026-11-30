import { z } from "zod";
import { apiRoute, ApiError, parseJson } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_NOTIFY_PREFS, generatePassword } from "@/lib/password";
import { optionalText } from "@/lib/validation/common";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  full_name: z.string().trim().min(1).max(200),
  position: optionalText(100),
  role: z.enum(["owner", "accountant", "restaurant_admin"]),
  restaurant_ids: z.array(z.string().uuid()).max(100).default([]),
  locale: z.enum(["uk", "ru", "en"]).default("uk"),
});

/** Створення співробітника (лише керівник). Пароль генерується й показується один раз. */
export const POST = apiRoute({ capability: "manageEmployees", rateLimit: { limit: 30, windowSec: 600, key: "employees" } }, async (req, { session }) => {
  const body = await parseJson(req, schema);
  if (body.role === "restaurant_admin" && body.restaurant_ids.length === 0) throw new ApiError(422, "restaurant_required");
  const admin = createAdminClient();
  if (body.restaurant_ids.length) {
    const { data: rs } = await admin.from("restaurants").select("id").eq("organization_id", session.organizationId).in("id", body.restaurant_ids);
    if ((rs?.length ?? 0) !== body.restaurant_ids.length) throw new ApiError(422, "invalid_restaurant");
  }
  const { data: exists } = await admin.from("users").select("id").ilike("email", body.email).maybeSingle();
  if (exists) throw new ApiError(409, "email_exists");

  const password = generatePassword();
  const { data: created, error } = await admin.auth.admin.createUser({ email: body.email, password, email_confirm: true });
  if (error || !created.user) throw new ApiError(409, "email_exists", error?.message);
  const uid = created.user.id;
  const { error: e1 } = await admin.from("users").insert({
    id: uid, organization_id: session.organizationId, email: body.email, full_name: body.full_name,
    position: body.position, locale: body.locale, notify_prefs: DEFAULT_NOTIFY_PREFS[body.role],
  });
  if (e1) {
    await admin.auth.admin.deleteUser(uid);
    throw new ApiError(500, "internal_error");
  }
  await admin.from("user_roles").insert({ user_id: uid, organization_id: session.organizationId, role: body.role });
  if (body.role === "restaurant_admin" && body.restaurant_ids.length) {
    await admin.from("restaurant_users").insert(body.restaurant_ids.map((rid) => ({ user_id: uid, restaurant_id: rid })));
  }
  const supabase = await createClient();
  await supabase.rpc("log_action", { p_action: "employee_created", p_entity: "users", p_entity_id: uid, p_data: { email: body.email, role: body.role } });
  return { id: uid, temp_password: password };
});
