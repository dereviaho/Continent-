import Decimal from "decimal.js";
import { dec, parseDecimal, sum } from "@/lib/money";

export interface MathLine {
  quantity: unknown;
  unit_price: unknown;
  line_total: unknown;
}

export interface MathInput {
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
  | { code: "missing_total" };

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
    if (q && p && t) {
      const expected = q.times(p);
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

  // Сума позицій має відповідати або сумі без ПДВ, або загальній сумі
  const candidates = [total, subtotal].filter(Boolean) as Decimal[];
  if (input.items.length > 0 && !candidates.some((c) => itemsSum.minus(c).abs().lte(tol(c)))) {
    const expectedAgainst = input.prices_include_vat === false && subtotal ? subtotal : total;
    issues.push({ code: "items_sum_mismatch", expected: itemsSum.toFixed(2), actual: dec(expectedAgainst).toFixed(2) });
  }
  return issues;
}
