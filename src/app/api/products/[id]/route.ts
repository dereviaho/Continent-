import { apiRoute, ApiError, dbError, parseJson, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { productSchema } from "@/lib/validation/product";
import { normalizeUnit } from "@/lib/normalize";

export const PATCH = apiRoute<{ id: string }>({ capability: "manageProducts" }, async (req, { params }) => {
  const body = await parseJson(req, productSchema.partial());
  const supabase = await createClient();
  const update = body.base_unit ? { ...body, base_unit: normalizeUnit(body.base_unit) } : body;
  const { error, count } = await supabase.from("products").update(update, { count: "exact" }).eq("id", uuid.parse(params.id));
  if (error) dbError(error);
  if (!count) throw new ApiError(404, "not_found");
  return { ok: true };
});
