import { apiRoute, ApiError, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";

export const GET = apiRoute<{ id: string }>({}, async (_req, { params }) => {
  const id = uuid.parse(params.id);
  const supabase = await createClient();
  const { data } = await supabase.from("invoices").select("id, status, recognition_error, version").eq("id", id).maybeSingle();
  if (!data) throw new ApiError(404, "invoice_not_found");
  return data;
});
