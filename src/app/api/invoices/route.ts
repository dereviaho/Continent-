import { z } from "zod";
import { apiRoute, ApiError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ALLOWED_TYPES, MAX_FILES, MAX_FILE_BYTES, resolveDeclaredMime } from "@/lib/files";
import { env } from "@/lib/env";

const schema = z.object({
  restaurant_id: z.string().uuid(),
  idempotency_key: z.string().min(8).max(100),
  files: z
    .array(z.object({ name: z.string().min(1).max(255), size: z.number().int().positive(), type: z.string().max(200).optional() }))
    .min(1)
    .max(MAX_FILES),
});

/**
 * Крок 1 завантаження: створює накладну і повертає підписані посилання для прямого завантаження
 * файлів у приватне сховище (обхід ліміту розміру тіла запиту serverless-функцій).
 */
export const POST = apiRoute({ capability: "uploadInvoices", rateLimit: { limit: 30, windowSec: 600, key: "upload" } }, async (req, { session }) => {
  const body = await parseJson(req, schema);
  if (!env.serviceRoleKey) throw new ApiError(500, "storage_not_configured");
  const files = body.files.map((f) => {
    const mime = resolveDeclaredMime(f.name, f.type);
    if (!mime) throw new ApiError(422, "bad_file_type", { name: f.name });
    if (f.size > MAX_FILE_BYTES) throw new ApiError(413, "file_too_large", { name: f.name });
    return { ...f, mime };
  });

  const supabase = await createClient();
  // Ідемпотентність: повторний запит з тим самим ключем повертає ту ж накладну
  const { data: existing } = await supabase.from("invoices").select("id, status")
    .eq("organization_id", session.organizationId).eq("idempotency_key", body.idempotency_key).maybeSingle();
  if (existing && existing.status !== "uploaded") return { invoice_id: existing.id, uploads: [] };

  let invoiceId = existing?.id as string | undefined;
  if (!invoiceId) {
    // RLS перевіряє доступ до ресторану
    const { data: inv, error } = await supabase.from("invoices").insert({
      organization_id: session.organizationId,
      restaurant_id: body.restaurant_id,
      uploaded_by: session.id,
      status: "uploaded",
      idempotency_key: body.idempotency_key,
    }).select("id").single();
    if (error || !inv) throw new ApiError(error?.code === "42501" ? 403 : 422, error?.code === "42501" ? "forbidden" : "invalid_restaurant");
    invoiceId = inv.id;
  }

  const admin = createAdminClient();
  await admin.from("invoice_files").delete().eq("invoice_id", invoiceId).eq("is_verified", false);
  const uploads = [];
  for (const [i, f] of files.entries()) {
    const path = `${session.organizationId}/${body.restaurant_id}/${invoiceId}/${i + 1}-${crypto.randomUUID()}.${ALLOWED_TYPES[f.mime].ext}`;
    const { data: signed, error } = await admin.storage.from("invoices").createSignedUploadUrl(path);
    if (error || !signed) throw new ApiError(500, "storage_error");
    await admin.from("invoice_files").insert({
      organization_id: session.organizationId,
      invoice_id: invoiceId,
      storage_path: path,
      original_name: f.name.slice(0, 255),
      mime_type: f.mime,
      size_bytes: f.size,
      page_no: i + 1,
      uploaded_by: session.id,
    });
    uploads.push({ path, token: signed.token, mime: f.mime });
  }
  return { invoice_id: invoiceId, uploads };
});
