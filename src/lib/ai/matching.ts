import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeText } from "@/lib/normalize";
import { similarity } from "@/lib/similarity";
import type { AiProvider, MatchCandidateLine } from "./providers/types";

export interface LineSuggestion {
  line: number;
  product_id: string | null;
  source: "alias" | "exact" | "ai" | null;
  confidence: number;
  reason?: string;
  candidates: { id: string; name: string; unit: string }[];
}

interface ProductRow {
  id: string;
  name: string;
  normalized_name: string;
  base_unit: string;
  package_size: string | null;
  attributes: string | null;
}

/**
 * Пропозиції співставлення позицій накладної з довідником.
 * Автоматично нічого не обʼєднується — результат лише пропозиція, яку підтверджує співробітник.
 */
export async function suggestProducts(
  admin: SupabaseClient,
  orgId: string,
  supplierId: string | null,
  lines: { name: string; unit: string }[],
  ai: AiProvider | null,
): Promise<LineSuggestion[]> {
  const [{ data: products }, { data: aliases }] = await Promise.all([
    admin.from("products").select("id, name, normalized_name, base_unit, package_size, attributes")
      .eq("organization_id", orgId).eq("is_archived", false).limit(5000),
    admin.from("product_aliases").select("normalized_alias, supplier_id, product_id").eq("organization_id", orgId).limit(20000),
  ]);
  const prods = (products ?? []) as ProductRow[];
  const byId = new Map(prods.map((p) => [p.id, p]));

  const result: LineSuggestion[] = lines.map((l, i) => {
    const n = normalizeText(l.name);
    const aliasSame = aliases?.find((a) => a.normalized_alias === n && supplierId && a.supplier_id === supplierId && byId.has(a.product_id));
    if (aliasSame) {
      const p = byId.get(aliasSame.product_id)!;
      return { line: i + 1, product_id: p.id, source: "alias", confidence: 1, candidates: [{ id: p.id, name: p.name, unit: p.base_unit }] };
    }
    const exact = prods.find((p) => p.normalized_name === n && p.base_unit === l.unit);
    if (exact) {
      return { line: i + 1, product_id: exact.id, source: "exact", confidence: 0.97, candidates: [{ id: exact.id, name: exact.name, unit: exact.base_unit }] };
    }
    const aliasOther = aliases?.find((a) => a.normalized_alias === n && byId.has(a.product_id));
    const scored = prods
      .map((p) => ({ p, s: similarity(l.name, p.name) + (p.base_unit === l.unit ? 0.05 : 0) }))
      .filter((x) => x.s >= 0.3)
      .sort((a, b) => b.s - a.s)
      .slice(0, 6)
      .map((x) => x.p);
    if (aliasOther && !scored.some((p) => p.id === aliasOther.product_id)) scored.unshift(byId.get(aliasOther.product_id)!);
    return {
      line: i + 1,
      product_id: null,
      source: null,
      confidence: 0,
      candidates: scored.map((p) => ({ id: p.id, name: p.name, unit: p.base_unit })),
    };
  });

  const toAsk: MatchCandidateLine[] = result
    .filter((r) => !r.product_id && r.candidates.length > 0)
    .map((r) => ({
      line: r.line,
      name: lines[r.line - 1].name,
      unit: lines[r.line - 1].unit,
      candidates: r.candidates.map((c) => {
        const p = byId.get(c.id)!;
        return { id: p.id, name: p.name, unit: p.base_unit, package_size: p.package_size, attributes: p.attributes };
      }),
    }));

  if (ai && toAsk.length > 0) {
    try {
      const res = await ai.matchProducts(toAsk);
      for (const m of res.matches) {
        const r = result.find((x) => x.line === m.line);
        if (!r || !m.product_id) continue;
        if (!r.candidates.some((c) => c.id === m.product_id)) continue; // захист від вигаданих id
        r.product_id = m.product_id;
        r.source = "ai";
        r.confidence = Math.max(0, Math.min(1, m.confidence));
        r.reason = m.reason;
      }
    } catch (e) {
      console.error("[match] ai failed", (e as Error).message);
    }
  }
  return result;
}
