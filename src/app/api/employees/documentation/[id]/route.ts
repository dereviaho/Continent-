import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ApiError, apiRoute, parseJson } from "@/lib/api";
import { isHrOnly } from "@/lib/hr-scope";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
const command = z.strictObject({ action: z.enum(["reset", "disable", "enable"]), confirmed: z.literal(true) });

export const POST = apiRoute<{ id: string }>({ capability: "manageEmployees", rateLimit: { key: "hr-account-management", limit: 12, windowSec: 300 } }, async (request, { session, params }) => {
  if (session.role !== "owner" || session.isDemoOrg) throw new ApiError(403, "forbidden");
  const id = z.uuid().parse(params.id);
  if (id === session.id) throw new ApiError(403, "forbidden");
  const input = await parseJson(request, command);
  const admin = createAdminClient();
  const scoped = () => admin.from("hr_document_access");
  const { data: grant, error } = await scoped().select("grantee_id,enabled").eq("organization_id", session.organizationId)
    .eq("owner_id", session.hrOwnerId ?? session.id).eq("grantee_id", id).maybeSingle();
  if (error) throw new ApiError(503, "hr_management_unavailable");
  if (!grant) throw new ApiError(404, "hr_grant_not_found");
  const identity = await admin.auth.admin.getUserById(id);
  if (identity.error || !identity.data.user || !isHrOnly(identity.data.user.app_metadata)) throw new ApiError(409, "hr_scope_mismatch");
  if (input.action === "reset") {
    if (!grant.enabled || !identity.data.user.email_confirmed_at ||
        (identity.data.user.banned_until && Date.parse(identity.data.user.banned_until) > Date.now())) {
      throw new ApiError(409, "hr_account_inactive");
    }
    const password = "A7!" + randomBytes(24).toString("base64url");
    const changed = await admin.auth.admin.updateUserById(id, { password });
    if (changed.error || !changed.data.user) throw new ApiError(503, "hr_management_unavailable");
    return Response.json({ password }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  }
  const enabled = input.action === "enable";
  if (grant.enabled === enabled) return { enabled };
  const updated = await scoped().update({ enabled }).eq("organization_id", session.organizationId)
    .eq("owner_id", session.hrOwnerId ?? session.id).eq("grantee_id", id).eq("enabled", grant.enabled).select("enabled").maybeSingle();
  if (updated.error) throw new ApiError(503, "hr_management_unavailable");
  if (!updated.data || updated.data.enabled !== enabled) throw new ApiError(409, "hr_access_changed");
  return { enabled };
});
