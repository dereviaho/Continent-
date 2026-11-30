import { z } from "zod";
import { apiRoute, ApiError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { getAiProvider } from "@/lib/ai";

const schema = z.object({ a_id: z.string().uuid(), b_id: z.string().uuid() });

/** Перевірка ІІ: чи є два товари ідентичними (лише порада, рішення за співробітником). */
export const POST = apiRoute({ capability: "manageProducts", rateLimit: { limit: 60, windowSec: 600, key: "merge-check" } }, async (req) => {
  const body = await parseJson(req, schema);
  const ai = getAiProvider();
  if (!ai) throw new ApiError(503, "ai_not_configured");
  const supabase = await createClient();
  const { data: prods } = await supabase.from("products").select("id, name, base_unit, package_size, attributes").in("id", [body.a_id, body.b_id]);
  const a = prods?.find((p) => p.id === body.a_id);
  const b = prods?.find((p) => p.id === body.b_id);
  if (!a || !b) throw new ApiError(404, "product_not_found");
  const res = await ai.matchProducts([{ line: 1, name: `${a.name}${a.attributes ? ` (${a.attributes})` : ""}`, unit: a.base_unit,
    candidates: [{ id: b.id, name: b.name, unit: b.base_unit, package_size: b.package_size, attributes: b.attributes }] }]);
  const m = res.matches[0];
  return { same: Boolean(m?.product_id === b.id), confidence: m?.confidence ?? 0, reason: m?.reason ?? "" };
});
