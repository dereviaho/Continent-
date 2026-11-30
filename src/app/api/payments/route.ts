import { z } from "zod";
import { apiRoute, dbError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { decimalString, isoDate, optionalText } from "@/lib/validation/common";

const schema = z.object({
  invoice_id: z.string().uuid(),
  amount: decimalString,
  paid_at: isoDate,
  method: z.enum(["bank", "cash", "card", "other"]).nullable().optional(),
  comment: optionalText(1000),
  idempotency_key: z.string().min(8).max(100),
});

/** Оплата накладної. Статус оплати розраховується тригером у БД. Перевищення боргу заборонено. */
export const POST = apiRoute({ capability: "managePayments", rateLimit: { limit: 120, windowSec: 300, key: "payments" } }, async (req, { session }) => {
  const body = await parseJson(req, schema);
  const supabase = await createClient();
  const { data: existing } = await supabase.from("payments").select("id").eq("organization_id", session.organizationId)
    .eq("idempotency_key", body.idempotency_key).maybeSingle();
  if (existing) return { id: existing.id, duplicate: true };
  const { data, error } = await supabase.from("payments").insert({
    organization_id: session.organizationId,
    invoice_id: body.invoice_id,
    amount: body.amount,
    paid_at: body.paid_at,
    method: body.method ?? null,
    comment: body.comment,
    idempotency_key: body.idempotency_key,
    created_by: session.id,
  }).select("id").single();
  if (error) dbError(error);
  return { id: data!.id };
});
