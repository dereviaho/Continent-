import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import type { Extraction } from "./schema";

/**
 * ДЕМО-розпізнавання (лише коли NEXT_PUBLIC_DEMO_MODE=true і немає ключа AI).
 * Генерує тестові дані з довідника — явно позначається в інтерфейсі як НЕ взяте з документа.
 */
export async function demoExtraction(admin: SupabaseClient, orgId: string): Promise<Extraction> {
  const [{ data: suppliers }, { data: products }] = await Promise.all([
    admin.from("suppliers").select("name, edrpou").eq("organization_id", orgId).limit(50),
    admin.from("products").select("name, base_unit, current_price").eq("organization_id", orgId).eq("is_archived", false).not("current_price", "is", null).limit(200),
  ]);
  const sup = suppliers?.[Math.floor(Math.random() * Math.max(1, suppliers.length))];
  const pool = [...(products ?? [])].sort(() => Math.random() - 0.5).slice(0, 3 + Math.floor(Math.random() * 4));
  const f = (value: string | null, confidence = 0.95) => ({ value, confidence });
  let total = new Decimal(0);
  const items = pool.map((p, i) => {
    const qty = new Decimal(1 + Math.floor(Math.random() * 20));
    const factor = 1 + (Math.random() * 0.2 - 0.07);
    const price = new Decimal(p.current_price ?? 100).times(factor).toDecimalPlaces(2);
    const lineTotal = qty.times(price).toDecimalPlaces(2);
    total = total.plus(lineTotal);
    return {
      name: f(p.name, i === 1 ? 0.62 : 0.94),
      quantity: f(qty.toFixed(0)),
      unit: f(p.base_unit),
      unit_price: f(price.toFixed(2), i === 2 ? 0.7 : 0.93),
      line_total: f(lineTotal.toFixed(2)),
      vat_rate: f("20", 0.8),
      package_size: f(null, 0), package_unit: f(null, 0),
    };
  });
  const vat = total.div(6).toDecimalPlaces(2);
  const today = new Date().toISOString().slice(0, 10);
  return {
    document_type: "invoice",
    language: "uk",
    handwritten: false,
    supplier_legal_type: { value: null, confidence: 0 },
    supplier_iban: f(null, 0),
    recipient_legal_type: { value: null, confidence: 0 },
    recipient_name: f(null, 0),
    recipient_edrpou: f(null, 0),
    supplier_name: f(sup?.name ?? "ТОВ «Демо-постачальник» [ТЕСТ]"),
    supplier_edrpou: f(sup?.edrpou ?? null, sup?.edrpou ? 0.9 : 0),
    invoice_number: f(`TEST-${Math.floor(1000 + Math.random() * 8999)}`, 0.9),
    invoice_date: f(today, 0.9),
    subtotal: f(total.minus(vat).toFixed(2), 0.9),
    vat_amount: f(vat.toFixed(2), 0.9),
    total_amount: f(total.toFixed(2), 0.95),
    vat_rate: f("20", 0.9),
    prices_include_vat: { value: true, confidence: 0.8 },
    items,
    doubts: ["ДЕМО: дані згенеровано, а не прочитано з документа"],
    overall_confidence: 0.85,
  };
}
