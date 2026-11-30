import { z } from "zod";
import { apiRoute, ApiError, dbError, parseJson, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  sort_order: z.number().int().min(0).max(10000).optional(),
  is_archived: z.boolean().optional(),
});

export const PATCH = apiRoute<{ id: string }>({ capability: "manageCategories" }, async (req, { params }) => {
  const body = await parseJson(req, schema);
  const supabase = await createClient();
  // зміна назви системної категорії знімає автоматичний переклад
  const update = body.name ? { ...body, code: null } : body;
  const { data: cat } = await supabase.from("product_categories").select("code").eq("id", uuid.parse(params.id)).maybeSingle();
  if (!cat) throw new ApiError(404, "not_found");
  if (cat.code === "other" && body.is_archived) throw new ApiError(422, "cannot_archive_default");
  const { error } = await supabase.from("product_categories").update(cat.code === "other" ? body : update).eq("id", uuid.parse(params.id));
  if (error) dbError(error);
  return { ok: true };
});
