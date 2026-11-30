import { after } from "next/server";
import { apiRoute, ApiError, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_FILE_BYTES, mimeCompatible, sha256Hex, sniffMime } from "@/lib/files";
import { recognizeInvoice } from "@/lib/ai/recognize";
import { notifyInvoiceEvent } from "@/lib/notifications";

export const maxDuration = 300;

/**
 * Крок 2: сервер перевіряє реально завантажені файли (сигнатура, розмір, хеш),
 * позначає можливі дублікати та запускає розпізнавання у фоні.
 */
export const POST = apiRoute<{ id: string }>({ capability: "uploadInvoices" }, async (_req, { params }) => {
  const id = uuid.parse(params.id);
  const supabase = await createClient();
  const { data: inv } = await supabase.from("invoices").select("id, organization_id, status").eq("id", id).maybeSingle();
  if (!inv) throw new ApiError(404, "invoice_not_found");
  if (inv.status !== "uploaded") return { invoice_id: id, status: inv.status };

  const admin = createAdminClient();
  const { data: files } = await admin.from("invoice_files").select("id, storage_path, mime_type").eq("invoice_id", id);
  if (!files?.length) throw new ApiError(422, "no_files");

  let duplicateFile = false;
  for (const f of files) {
    const { data: blob, error } = await admin.storage.from("invoices").download(f.storage_path);
    if (error || !blob) throw new ApiError(422, "file_missing", { path: f.storage_path });
    const buf = new Uint8Array(await blob.arrayBuffer());
    const actual = sniffMime(buf.subarray(0, 32));
    if (buf.byteLength > MAX_FILE_BYTES || !mimeCompatible(f.mime_type, actual)) {
      await admin.storage.from("invoices").remove([f.storage_path]);
      await admin.from("invoice_files").delete().eq("id", f.id);
      throw new ApiError(422, "bad_file_type");
    }
    const sha = await sha256Hex(buf);
    const { data: same } = await admin.from("invoice_files").select("id").eq("organization_id", inv.organization_id)
      .eq("sha256", sha).neq("invoice_id", id).limit(1);
    if (same?.length) duplicateFile = true;
    await admin.from("invoice_files").update({ sha256: sha, size_bytes: buf.byteLength, is_verified: true }).eq("id", f.id);
  }

  await admin.from("invoices").update({ status: "recognizing", is_duplicate_suspect: duplicateFile }).eq("id", id);
  after(async () => {
    if (duplicateFile) await notifyInvoiceEvent("duplicate_invoice", id);
    await recognizeInvoice(id);
  });
  return { invoice_id: id, status: "recognizing", duplicate_file: duplicateFile };
});
