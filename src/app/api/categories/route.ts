import { z } from "zod";
import { apiRoute, dbError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({ name: z.string().trim().min(1).max(100), sort_order: z.number().int().min(0).max(10000).optional() });

export const POST = apiRoute({ capability: "manageCategories" }, async (req, { session }) => {
  const body = await parseJson(req, schema);
  const supabase = await createClient();
  const { data, error } = await supabase.from("product_categories").insert({ ...body, organization_id: session.organizationId }).select("id").single();
  if (error) dbError(error);
  return { id: data!.id };
});
