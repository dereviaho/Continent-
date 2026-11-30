import { apiRoute, ApiError, uuid } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { generatePassword } from "@/lib/password";

export const POST = apiRoute<{ id: string }>({ capability: "manageEmployees", rateLimit: { limit: 20, windowSec: 600, key: "reset-pw" } }, async (_req, { params, session }) => {
  const id = uuid.parse(params.id);
  const admin = createAdminClient();
  const { data: target } = await admin.from("users").select("organization_id").eq("id", id).maybeSingle();
  if (!target || target.organization_id !== session.organizationId) throw new ApiError(404, "not_found");
  const password = generatePassword();
  const { error } = await admin.auth.admin.updateUserById(id, { password });
  if (error) throw new ApiError(500, "internal_error");
  const supabase = await createClient();
  await supabase.rpc("log_action", { p_action: "password_reset", p_entity: "users", p_entity_id: id });
  return { temp_password: password };
});
