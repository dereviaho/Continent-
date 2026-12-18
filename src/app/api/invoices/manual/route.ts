import { z } from "zod";
import { apiRoute, ApiError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const schema = z.object({ restaurant_id: z.string().uuid(), idempotency_key: z.string().min(8).max(100) });

/** Накладна для ручного введення (без файлу / без AI). */
export const POST = apiRoute({ capability: "uploadInvoices", rateLimit: { limit: 30, windowSec: 600, key: "upload" } }, async (req, { session }) => {
  const body = await parseJson(req, schema);
  const supabase = await createClient();
  const { data: existing } = await supabase.from("invoices").select("id").eq("organization_id", session.organizationId)
    .eq("idempotency_key", body.idempotency_key).maybeSingle();
  if (existing) return { invoice_id: existing.id };
  const { data, error } = await supabase.from("invoices").insert({
    organization_id: session.organizationId,
    restaurant_id: body.restaurant_id,
    uploaded_by: session.id,
    status: "uploaded",
    idempotency_key: body.idempotency_key,
  }).select("id").single();
  if (error || !data) throw new ApiError(403, "forbidden");
  const { error: updateError } = await createAdminClient().from("invoices")
    .update({ status: "pending_review", recognition: { manual: true }, cash_purchase: true })
    .eq("organization_id", session.organizationId).eq("id", data.id);
  if (updateError) throw new ApiError(500, "manual_draft_unavailable");
  return { invoice_id: data.id };
});
