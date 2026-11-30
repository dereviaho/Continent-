import { z } from "zod";
import { apiRoute, dbError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({ source_id: z.string().uuid(), target_id: z.string().uuid() });

/** Обʼєднання товарів — лише явною дією співробітника. */
export const POST = apiRoute({ capability: "manageProducts" }, async (req) => {
  const body = await parseJson(req, schema);
  const supabase = await createClient();
  const { error } = await supabase.rpc("merge_products", { p_source: body.source_id, p_target: body.target_id });
  if (error) dbError(error);
  return { ok: true };
});
