import { z } from "zod";
import { apiRoute, ApiError, parseJson, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { can } from "@/lib/permissions";
import { optionalIsoDate, optionalText } from "@/lib/validation/common";

const patchSchema = z.object({
  status: z.enum(["needs_fix", "pending_review"]).optional(),
  review_comment: optionalText(1000),
  accounting_comment: optionalText(2000),
  due_date: optionalIsoDate,
});

export const PATCH = apiRoute<{ id: string }>({}, async (req, { params, session }) => {
  const id = uuid.parse(params.id);
  const raw = await req.clone().json().catch(() => ({}));
  const body = await parseJson(req, patchSchema);
  const update: Record<string, unknown> = {};
  if (body.status) update.status = body.status;
  if ("review_comment" in raw) update.review_comment = body.review_comment;
  if ("accounting_comment" in raw || "due_date" in raw) {
    if (!can(session.role, "managePayments")) throw new ApiError(403, "forbidden");
    if ("accounting_comment" in raw) update.accounting_comment = body.accounting_comment;
    if ("due_date" in raw) update.due_date = body.due_date;
  }
  if (Object.keys(update).length === 0) return { ok: true };
  const supabase = await createClient();
  const { data: inv } = await supabase.from("invoices").select("status").eq("id", id).maybeSingle();
  if (!inv) throw new ApiError(404, "invoice_not_found");
  if (body.status && (inv.status === "confirmed" || inv.status === "recognizing")) throw new ApiError(409, "invalid_status");
  const { error, count } = await supabase.from("invoices").update(update, { count: "exact" }).eq("id", id);
  if (error || !count) throw new ApiError(403, "forbidden");
  return { ok: true };
});

/** Видалення непідтвердженої накладної разом з файлами (RLS: керівник/бухгалтер або автор). */
export const DELETE = apiRoute<{ id: string }>({}, async (_req, { params }) => {
  const id = uuid.parse(params.id);
  const supabase = await createClient();
  const { data: files } = await supabase.from("invoice_files").select("storage_path").eq("invoice_id", id);
  const { error, count } = await supabase.from("invoices").delete({ count: "exact" }).eq("id", id).neq("status", "confirmed");
  if (error || !count) throw new ApiError(403, "forbidden");
  if (files?.length) await createAdminClient().storage.from("invoices").remove(files.map((f) => f.storage_path));
  return { ok: true };
});
