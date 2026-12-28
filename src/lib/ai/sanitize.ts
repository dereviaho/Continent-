import type { Extraction } from "./schema";
import { normalizeEdrpou, normalizeUnit } from "@/lib/normalize";
import { parseDecimal } from "@/lib/money";
import { isIsoDate } from "@/lib/periods";

export const LOW_CONFIDENCE = 0.8;

function cleanNumber(v: string | null): string | null {
  const d = parseDecimal(v);
  return d && d.gte(0) ? d.toString() : null;
}

/** Нормалізація відповіді AI: формати чисел, дат, одиниць, ЄДРПОУ. Нічого не домислюється. */
export function sanitizeExtraction(x: Extraction): Extraction {
  const num = (f: { value: string | null; confidence: number }) => {
    const v = cleanNumber(f.value);
    return { value: v, confidence: v === null ? 0 : f.confidence };
  };
  const pct = (f: NonNullable<Extraction["discount_percent"]> | undefined) => {
    if (!f) return undefined;
    const value = num(f);
    return Number(value.value) > 100 ? { value: null, confidence: 0 } : value;
  };
  const date = x.invoice_date.value && isIsoDate(x.invoice_date.value) ? x.invoice_date : { value: null, confidence: 0 };
  const edrpou = normalizeEdrpou(x.supplier_edrpou.value);
  const code=(f: {value:string|null;confidence:number}|undefined)=>{
    if(!f)return undefined;
    const value=f.value?.trim()??"";
    return value&&value.length<=100&&!/[\x00-\x1f\x7f]/.test(value)?{value,confidence:f.confidence}:{value:null,confidence:0};
  };
  return {
    ...x,
    supplier_edrpou: { value: edrpou, confidence: edrpou ? x.supplier_edrpou.confidence : 0 },
    invoice_date: date,
    subtotal: num(x.subtotal),
    discount_amount: x.discount_amount ? num(x.discount_amount) : undefined,
    discount_percent: pct(x.discount_percent),
    vat_amount: num(x.vat_amount),
    total_amount: num(x.total_amount),
    vat_rate: num(x.vat_rate),
    items: x.items.map((it) => ({
      ...it,
      article_number:code(it.article_number),
      profit_code:code(it.profit_code),
      unit: { value: it.unit.value ? normalizeUnit(it.unit.value) : null, confidence: it.unit.confidence },
      quantity: num(it.quantity),
      unit_price: num(it.unit_price),
      line_total: num(it.line_total),
      discount_amount: it.discount_amount ? num(it.discount_amount) : undefined,
      discount_percent: pct(it.discount_percent),
      vat_rate: num(it.vat_rate),
      package_size: num(it.package_size),
      package_unit: { ...it.package_unit, value: it.package_unit.value ? normalizeUnit(it.package_unit.value) : null },
    })),
  };
}

