import { NextResponse } from "next/server";
import { apiRoute, ApiError, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";

/**
 * Доступ до оригіналу: перевірка прав через RLS, потім одноразове посилання на 60 секунд.
 * Публічних посилань на фінансові документи немає.
 */
export const GET = apiRoute<{ id: string; fileId: string }>({}, async (_req, { params }) => {
  const supabase = await createClient();
  const { data: file } = await supabase.from("invoice_files").select("storage_path, original_name")
    .eq("id", uuid.parse(params.fileId)).eq("invoice_id", uuid.parse(params.id)).maybeSingle();
  if (!file) throw new ApiError(404, "file_not_found");
  const { data, error } = await supabase.storage.from("invoices").createSignedUrl(file.storage_path, 60);
  if (error || !data) throw new ApiError(404, "file_not_found");
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
});
