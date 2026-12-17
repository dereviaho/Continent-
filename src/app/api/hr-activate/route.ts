import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, assertSameOrigin, enforceRateLimit, errorResponse, parseJson } from "@/lib/api";
import { isHrOnly } from "@/lib/hr-scope";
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
    if (!entry) throw new ApiError(410, "activation_expired");
    const [membership, identity] = await Promise.all([
      admin.from("hr_document_access").select("grantee_id").eq("grantee_id", entry.grantee_id).eq("enabled", true).maybeSingle(),
      admin.auth.admin.getUserById(entry.grantee_id),
    ]);
    if (membership.error || identity.error || !membership.data || !isHrOnly(identity.data.user?.app_metadata)) {
      throw new ApiError(410, "activation_expired");
    }
    const updated = await admin.auth.admin.updateUserById(entry.grantee_id, { password, email_confirm: true });
    if (updated.error || !updated.data.user) throw new ApiError(503, "activation_unavailable");
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
