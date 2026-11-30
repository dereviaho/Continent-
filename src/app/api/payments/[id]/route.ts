import { apiRoute, ApiError, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";

export const DELETE = apiRoute<{ id: string }>({ capability: "managePayments" }, async (_req, { params }) => {
  const supabase = await createClient();
  const { error, count } = await supabase.from("payments").delete({ count: "exact" }).eq("id", uuid.parse(params.id));
  if (error || !count) throw new ApiError(404, "not_found");
  return { ok: true };
});
