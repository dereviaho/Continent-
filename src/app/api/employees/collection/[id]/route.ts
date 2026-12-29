import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ApiError, apiRoute, parseJson } from "@/lib/api";
import { isCollectionOnly } from "@/lib/hr-scope";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
const command = z.strictObject({ action: z.enum(["reset", "disable", "enable"]), confirmed: z.literal(true) });

export const POST = apiRoute<{ id: string }>({ capability: "manageEmployees", rateLimit: { key: "collection-account-management", limit: 12, windowSec: 300 } }, async (request, { session, params }) => {
  if (session.role !== "owner" || session.isDemoOrg) throw new ApiError(403, "forbidden");
  const id = z.uuid().parse(params.id);
  if (id === session.id) throw new ApiError(403, "forbidden");
  const input = await parseJson(request, command);
  const admin = createAdminClient();
  const scoped = () => admin.from("cash_collection_access");
  const { data: grant, error } = await scoped().select("grantee_id,enabled").eq("organization_id", session.organizationId).eq("grantee_id", id).maybeSingle();
  if (error) throw new ApiError(503, "collection_management_unavailable");
  if (!grant) throw new ApiError(404, "collection_grant_not_found");
  const identity = await admin.auth.admin.getUserById(id);
  if (identity.error || !identity.data.user || !isCollectionOnly(identity.data.user.app_metadata)) throw new ApiError(409, "collection_scope_mismatch");
  if (input.action === "reset") {
    if (!grant.enabled || (identity.data.user.banned_until && Date.parse(identity.data.user.banned_until) > Date.now())) throw new ApiError(409, "collection_account_inactive");
    const revoked = await admin.from("collection_activation_tokens").delete().eq("grantee_id", id);
    if (revoked.error) throw new ApiError(503, "collection_management_unavailable");
    const password = "A7!" + randomBytes(24).toString("base64url");
    const changed = await admin.auth.admin.updateUserById(id, { password, email_confirm: true });
    if (changed.error || !changed.data.user) throw new ApiError(503, "collection_management_unavailable");
    return Response.json({ password }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  }
  const enabled = input.action === "enable";
  if (grant.enabled === enabled) return { enabled };
  const updated = await scoped().update({ enabled }).eq("organization_id", session.organizationId)
    .eq("grantee_id", id).eq("enabled", grant.enabled).select("enabled").maybeSingle();
  if (updated.error) throw new ApiError(503, "collection_management_unavailable");
  if (!updated.data || updated.data.enabled !== enabled) throw new ApiError(409, "collection_access_changed");
  return { enabled };
});
