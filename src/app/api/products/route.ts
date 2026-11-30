import { apiRoute, dbError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { productSchema } from "@/lib/validation/product";
import { normalizeUnit } from "@/lib/normalize";

export const POST = apiRoute({ capability: "manageProducts" }, async (req, { session }) => {
  const body = await parseJson(req, productSchema);
  const supabase = await createClient();
  const { data, error } = await supabase.from("products")
    .insert({ ...body, base_unit: normalizeUnit(body.base_unit), organization_id: session.organizationId, created_by: session.id })
    .select("id").single();
  if (error) dbError(error);
  return { id: data!.id };
});
