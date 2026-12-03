import { apiRoute } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { normalizeText } from "@/lib/normalize";

/** Пошук товарів довідника (для співставлення позицій накладної). */
export const GET = apiRoute({ rateLimit: { limit: 300, windowSec: 60, key: "product-search" } }, async (req) => {
  const q = normalizeText(new URL(req.url).searchParams.get("q") ?? "").slice(0, 80);
  const supabase = await createClient();
  let query = supabase.from("products").select("id, name, base_unit, package_size, current_price, category_id, profit_code").eq("is_archived", false).order("name").limit(30);
  if (q) query = query.ilike("normalized_name", `%${q.replace(/[%_]/g, "")}%`);
  const { data } = await query;
  return { items: data ?? [] };
});
