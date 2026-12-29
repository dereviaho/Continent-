import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, assertSameOrigin, enforceRateLimit, errorResponse, parseJson } from "@/lib/api";
import { isHrOnly, isCollectionOnly } from "@/lib/hr-scope";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
const input = z.strictObject({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  password: z.string().min(12).max(72).refine((s) => Buffer.byteLength(s, "utf8") <= 72),
});

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    if (Number(request.headers.get("content-length") ?? 0) > 2048) throw new ApiError(413, "invalid_input");
    const { token, password } = await parseJson(request, input);
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    await enforceRateLimit("hr-activation:" + ip, 12, 600);
    const hash = createHash("sha256").update(token).digest("hex");
    const admin = createAdminClient();
    // Delete and return atomically: a concurrent redemption must receive no row.
    const { data: entry, error } = await admin.from("hr_activation_tokens").delete()
      .eq("token_hash", hash).gt("expires_at", new Date().toISOString()).select("grantee_id").maybeSingle();
    if (error) throw new ApiError(503, "activation_unavailable");
    let target = entry?.grantee_id;
    let scope: "hr" | "collection" = "hr";
    if (!target) {
      const result = await admin.from("collection_activation_tokens").delete()
        .eq("token_hash", hash).gt("expires_at", new Date().toISOString()).select("grantee_id").maybeSingle();
      if (result.error) throw new ApiError(503, "activation_unavailable");
      target = result.data?.grantee_id;
      scope = "collection";
    }
    if (!target) throw new ApiError(410, "activation_expired");
    const [membership, identity] = await Promise.all([
      scope === "hr" ? admin.from("hr_document_access").select("grantee_id").eq("grantee_id", target).eq("enabled", true).maybeSingle()
        : admin.from("cash_collection_access").select("grantee_id").eq("grantee_id", target).eq("enabled", true).maybeSingle(),
      admin.auth.admin.getUserById(target),
    ]);
    const allowed = scope === "hr" ? isHrOnly(identity.data.user?.app_metadata) : isCollectionOnly(identity.data.user?.app_metadata);
    if (membership.error || identity.error || !membership.data || !allowed) {
      throw new ApiError(410, "activation_expired");
    }
    const updated = await admin.auth.admin.updateUserById(target, { password, email_confirm: true });
    if (updated.error || !updated.data.user) throw new ApiError(503, "activation_unavailable");
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
