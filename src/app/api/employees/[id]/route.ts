import { z } from "zod";
import { apiRoute, ApiError, parseJson, uuid } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { optionalText } from "@/lib/validation/common";

const schema = z.object({
  full_name: z.string().trim().min(1).max(200).optional(),
  position: optionalText(100),
  role: z.enum(["owner", "accountant", "restaurant_admin"]).optional(),
  restaurant_ids: z.array(z.string().uuid()).max(100).optional(),
  is_active: z.boolean().optional(),
  notify_prefs: z.record(z.string(), z.boolean()).optional(),
  telegram_chat_id: z.union([z.string().regex(/^-?\d{3,20}$/), z.null()]).optional(),
});

export const PATCH = apiRoute<{ id: string }>({ capability: "manageEmployees" }, async (req, { params, session }) => {
  const id = uuid.parse(params.id);
  const raw = await req.clone().json().catch(() => ({}));
  const body = await parseJson(req, schema);
  if (id === session.id && (body.is_active === false || (body.role && body.role !== "owner"))) throw new ApiError(422, "self_lock");

  const admin = createAdminClient();
  const { data: target } = await admin.from("users").select("id, organization_id, notify_prefs").eq("id", id).maybeSingle();
  if (!target || target.organization_id !== session.organizationId) throw new ApiError(404, "not_found");

  const update: Record<string, unknown> = {};
  if (body.full_name) update.full_name = body.full_name;
  if ("position" in raw) update.position = body.position;
  if (body.is_active !== undefined) update.is_active = body.is_active;
  if (body.notify_prefs) update.notify_prefs = { ...(target.notify_prefs as object), ...body.notify_prefs };
  if ("telegram_chat_id" in raw) update.telegram_chat_id = body.telegram_chat_id;
  if (Object.keys(update).length) await admin.from("users").update(update).eq("id", id);

  if (body.role) {
    await admin.from("user_roles").upsert({ user_id: id, organization_id: session.organizationId, role: body.role });
  }
  const role = body.role ?? (await admin.from("user_roles").select("role").eq("user_id", id).single()).data?.role;
  if (body.restaurant_ids || body.role) {
    const ids = role === "restaurant_admin" ? body.restaurant_ids : [];
    if (ids !== undefined) {
      if (role === "restaurant_admin" && ids.length === 0) throw new ApiError(422, "restaurant_required");
      if (ids.length) {
        const { data: rs } = await admin.from("restaurants").select("id").eq("organization_id", session.organizationId).in("id", ids);
        if ((rs?.length ?? 0) !== ids.length) throw new ApiError(422, "invalid_restaurant");
      }
      await admin.from("restaurant_users").delete().eq("user_id", id);
      if (ids.length) await admin.from("restaurant_users").insert(ids.map((rid) => ({ user_id: id, restaurant_id: rid })));
    }
  }
  if (body.is_active !== undefined) {
    // вимкнений користувач не може увійти (блокування в Supabase Auth)
    await admin.auth.admin.updateUserById(id, { ban_duration: body.is_active ? "none" : "876000h" });
  }
  const supabase = await createClient();
  await supabase.rpc("log_action", { p_action: "employee_updated", p_entity: "users", p_entity_id: id, p_data: raw });
  return { ok: true };
});
