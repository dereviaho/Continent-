import { apiRoute, ApiError, dbError, parseJson, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { supplierSchema } from "@/lib/validation/supplier";

export const PATCH = apiRoute<{ id: string }>({ capability: "manageSuppliers" }, async (req, { params }) => {
  const body = await parseJson(req, supplierSchema.partial());
  const supabase = await createClient();
  const { error, count } = await supabase.from("suppliers").update(body, { count: "exact" }).eq("id", uuid.parse(params.id));
  if (error) dbError(error);
  if (!count) throw new ApiError(404, "not_found");
  return { ok: true };
});
