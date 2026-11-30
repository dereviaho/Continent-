import { apiRoute, ApiError, dbError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { supplierSchema } from "@/lib/validation/supplier";
import { normalizeText } from "@/lib/normalize";

/** Новий постачальник. Дублікати блокуються: за ЄДРПОУ (унікальний індекс) і за назвою без ЄДРПОУ. */
export const POST = apiRoute({ capability: "manageSuppliers" }, async (req, { session }) => {
  const body = await parseJson(req, supplierSchema);
  const supabase = await createClient();
  if (!body.edrpou) {
    const { data: same } = await supabase.from("suppliers").select("id").eq("organization_id", session.organizationId)
      .eq("normalized_name", normalizeText(body.name)).limit(1);
    if (same?.length) throw new ApiError(409, "already_exists", { id: same[0].id });
  }
  const { data, error } = await supabase.from("suppliers").insert({ ...body, organization_id: session.organizationId }).select("id").single();
  if (error) dbError(error);
  return { id: data!.id };
});
