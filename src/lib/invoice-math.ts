import Decimal from "decimal.js";
import { dec, parseDecimal, sum } from "@/lib/money";

type Discount = { discount_amount?: unknown; discount_percent?: unknown };

export interface MathLine extends Discount {
  quantity: unknown;
  unit_price: unknown;
  line_total: unknown;
}

export interface MathInput extends Discount {
  items: MathLine[];
  subtotal?: unknown;
  vat_amount?: unknown;
  total_amount?: unknown;
  prices_include_vat?: boolean;
}

export type MathIssue =
  | { code: "line_total_mismatch"; line: number; expected: string; actual: string }
  | { code: "subtotal_mismatch"; expected: string; actual: string }
  | { code: "total_mismatch"; expected: string; actual: string }
  | { code: "items_sum_mismatch"; expected: string; actual: string }
  | { code: "missing_total" }
  | { code: "line_discount_invalid"; line: number }
  | { code: "invoice_discount_invalid" };

export function hasInvoiceDiscount(fields: Discount): boolean {
  return [fields.discount_amount, fields.discount_percent].some((value) => typeof value === "number" || (typeof value === "string" && value.trim() !== ""));
}

/** Use the printed monetary amount, not amount plus percent. Compare both when supplied. */
function afterDiscount(base: Decimal, fields: Discount) {
  const amount = parseDecimal(fields.discount_amount);
  const percent = parseDecimal(fields.discount_percent);
  const fromPercent = percent?.times(base).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const off = amount ?? fromPercent ?? new Decimal(0);
  const valid = (!hasInvoiceDiscount({ discount_amount: fields.discount_amount }) || amount !== null)
    && (!hasInvoiceDiscount({ discount_percent: fields.discount_percent }) || percent !== null)
    && (percent === null || (percent.gte(0) && percent.lte(100)))
    && off.gte(0) && off.lte(base.toDecimalPlaces(2, Decimal.ROUND_HALF_UP))
    && (!amount || !fromPercent || amount.minus(fromPercent).abs().lte(0.05));
  return valid ? base.minus(off).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : null;
}

export function discountedLineTotal(line: MathLine): string | null {
  const q = parseDecimal(line.quantity);
  const p = parseDecimal(line.unit_price);
  return q && p && hasInvoiceDiscount(line) ? afterDiscount(q.times(p), line)?.toFixed(2) ?? null : null;
}

export function discountedInvoiceTotal(input: MathInput): { total: string; subtotal?: string } | null {
  if (!hasInvoiceDiscount(input) || !input.items.length) return null;
  const amounts = input.items.map((i) => parseDecimal(i.line_total));
  if (amounts.some((value) => value === null)) return null;
  const net = afterDiscount(sum(amounts), input);
  if (net === null) return null;
  const vat = parseDecimal(input.vat_amount);
  if (input.prices_include_vat === false) return vat ? { subtotal: net.toFixed(2), total: net.plus(vat).toFixed(2) } : null;
  if (vat && vat.gt(net)) return null;
  return { total: net.toFixed(2), ...(vat ? { subtotal: net.minus(vat).toFixed(2) } : {}) };
}

/**
 * Перевірка математичної коректності накладної.
 * tolerance — допустиме відхилення в гривнях на заокруглення (за замовчуванням 0,05 грн або 0,1% суми).
 */
export function checkInvoiceMath(input: MathInput, tolerance = 0.05): MathIssue[] {
  const issues: MathIssue[] = [];
  const tol = (base: Decimal) => Decimal.max(new Decimal(tolerance), base.abs().times(0.001));

  input.items.forEach((it, idx) => {
    const q = parseDecimal(it.quantity);
    const p = parseDecimal(it.unit_price);
    const t = parseDecimal(it.line_total);
    if (q && p) {
      const base = q.times(p);
      const expected = hasInvoiceDiscount(it) ? afterDiscount(base, it) : base;
      if (!expected) {
        issues.push({ code: "line_discount_invalid", line: idx + 1 });
        return;
      }
      if (!t) return;
      if (expected.minus(t).abs().gt(tol(t))) {
        issues.push({ code: "line_total_mismatch", line: idx + 1, expected: expected.toFixed(2), actual: t.toFixed(2) });
      }
    }
  });

  const itemsSum = sum(input.items.map((i) => parseDecimal(i.line_total) ?? 0));
  const subtotal = parseDecimal(input.subtotal);
  const vat = parseDecimal(input.vat_amount);
  const total = parseDecimal(input.total_amount);

  if (!total) {
    issues.push({ code: "missing_total" });
    return issues;
  }

  if (subtotal && vat) {
    const expected = subtotal.plus(vat);
    if (expected.minus(total).abs().gt(tol(total))) {
      issues.push({ code: "total_mismatch", expected: expected.toFixed(2), actual: total.toFixed(2) });
    }
  }

  if (hasInvoiceDiscount(input) && input.items.length) {
    const expected = afterDiscount(itemsSum, input);
    if (!expected) issues.push({ code: "invoice_discount_invalid" });
    else {
      const actual = input.prices_include_vat === false ? subtotal ?? (vat ? total.minus(vat) : null) : total;
      if (actual && expected.minus(actual).abs().gt(tol(actual))) {
        issues.push({ code: "items_sum_mismatch", expected: expected.toFixed(2), actual: actual.toFixed(2) });
      }
    }
    return issues;
  }

  // Сума позицій має відповідати або сумі без ПДВ, або загальній сумі
  const candidates = [total, subtotal].filter(Boolean) as Decimal[];
  if (input.items.length > 0 && !candidates.some((c) => itemsSum.minus(c).abs().lte(tol(c)))) {
    const expectedAgainst = input.prices_include_vat === false && subtotal ? subtotal : total;
    issues.push({ code: "items_sum_mismatch", expected: itemsSum.toFixed(2), actual: dec(expectedAgainst).toFixed(2) });
  }
  return issues;
}
