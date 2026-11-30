/** Чисті функції агрегації (без БД) — покриті тестами. */
import Decimal from "decimal.js";
import { dec } from "@/lib/money";

export interface PurchaseLine {
  item_id: string;
  invoice_id: string;
  restaurant_id: string;
  restaurant_name: string;
  supplier_id: string | null;
  supplier_name: string | null;
  product_id: string | null;
  product_name: string | null;
  category_id: string | null;
  category_code: string | null;
  category_name: string | null;
  invoice_date: string;
  invoice_number: string | null;
  name_raw: string;
  quantity: string;
  unit: string;
  unit_price: string;
  line_total: string;
  prices_include_vat: boolean;
}

export interface Group {
  key: string;
  label: string;
  total: Decimal;
  quantity: Decimal;
  invoices: Set<string>;
  lines: number;
}

export function groupBy(lines: PurchaseLine[], keyFn: (l: PurchaseLine) => string | null, labelFn: (l: PurchaseLine) => string): Group[] {
  const map = new Map<string, Group>();
  for (const l of lines) {
    const key = keyFn(l) ?? "—";
    let g = map.get(key);
    if (!g) {
      g = { key, label: labelFn(l), total: new Decimal(0), quantity: new Decimal(0), invoices: new Set(), lines: 0 };
      map.set(key, g);
    }
    g.total = g.total.plus(dec(l.line_total));
    g.quantity = g.quantity.plus(dec(l.quantity));
    g.invoices.add(l.invoice_id);
    g.lines++;
  }
  return [...map.values()].sort((a, b) => b.total.cmp(a.total));
}

export function totalOf(lines: PurchaseLine[]): Decimal {
  return lines.reduce((acc, l) => acc.plus(dec(l.line_total)), new Decimal(0));
}

/** Денна/місячна динаміка. */
export function timeSeries(rows: { date: string; amount: string | number }[], granularity: "day" | "month") {
  const map = new Map<string, Decimal>();
  for (const r of rows) {
    const k = granularity === "day" ? r.date : r.date.slice(0, 7);
    map.set(k, (map.get(k) ?? new Decimal(0)).plus(dec(r.amount)));
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date, total: v.toDecimalPlaces(2).toNumber() }));
}

/** Доповнює денний ряд нулями для днів без закупівель. */
export function fillDays(series: { date: string; total: number }[], from: string, to: string) {
  const map = new Map(series.map((s) => [s.date, s.total]));
  const out: { date: string; total: number }[] = [];
  const d = new Date(from + "T00:00:00Z");
  const end = new Date(to + "T00:00:00Z");
  let guard = 0;
  while (d <= end && guard++ < 3700) {
    const k = d.toISOString().slice(0, 10);
    out.push({ date: k, total: map.get(k) ?? 0 });
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Ключ співставності ціни: товар + одиниця + умови ПДВ. */
const cmpKey = (l: PurchaseLine) => `${l.product_id}|${l.unit}|${l.prices_include_vat ? 1 : 0}`;

export interface SavingRow {
  product_id: string;
  product_name: string;
  unit: string;
  supplier_name: string;
  paid_total: Decimal;
  quantity: Decimal;
  avg_price: Decimal;
  best_price: Decimal;
  best_supplier: string;
  savings: Decimal;
}

/**
 * Потенційна економія: для кожної позиції — різниця з найнижчою ціною іншого постачальника
 * на той самий товар (та ж одиниця й умови ПДВ) за період × кількість.
 */
export function potentialSavings(lines: PurchaseLine[]): SavingRow[] {
  const best = new Map<string, { price: Decimal; supplier_id: string; supplier_name: string }[]>();
  for (const l of lines) {
    if (!l.product_id || !l.supplier_id) continue;
    const k = cmpKey(l);
    const arr = best.get(k) ?? [];
    const price = dec(l.unit_price);
    const ex = arr.find((x) => x.supplier_id === l.supplier_id);
    if (!ex) arr.push({ price, supplier_id: l.supplier_id, supplier_name: l.supplier_name ?? "—" });
    else if (price.lt(ex.price)) ex.price = price;
    best.set(k, arr);
  }
  const rows = new Map<string, SavingRow>();
  for (const l of lines) {
    if (!l.product_id || !l.supplier_id) continue;
    const others = (best.get(cmpKey(l)) ?? []).filter((x) => x.supplier_id !== l.supplier_id);
    if (!others.length) continue;
    const cheapest = others.reduce((a, b) => (b.price.lt(a.price) ? b : a));
    const price = dec(l.unit_price);
    if (!cheapest.price.lt(price)) continue;
    const k = `${cmpKey(l)}|${l.supplier_id}`;
    const r = rows.get(k) ?? {
      product_id: l.product_id, product_name: l.product_name ?? l.name_raw, unit: l.unit, supplier_name: l.supplier_name ?? "—",
      paid_total: new Decimal(0), quantity: new Decimal(0), avg_price: new Decimal(0),
      best_price: cheapest.price, best_supplier: cheapest.supplier_name, savings: new Decimal(0),
    };
    r.paid_total = r.paid_total.plus(dec(l.line_total));
    r.quantity = r.quantity.plus(dec(l.quantity));
    r.savings = r.savings.plus(price.minus(cheapest.price).times(dec(l.quantity)));
    rows.set(k, r);
  }
  return [...rows.values()]
    .map((r) => ({ ...r, avg_price: r.quantity.isZero() ? r.avg_price : r.paid_total.div(r.quantity), savings: r.savings.toDecimalPlaces(2) }))
    .sort((a, b) => b.savings.cmp(a.savings));
}

export interface PriceCompareRow {
  key: string;
  label: string;
  last_price: Decimal;
  last_date: string;
  avg_price: Decimal;
  min_price: Decimal;
  max_price: Decimal;
  quantity: Decimal;
  unit: string;
}

/** Порівняння цін товару між ресторанами або постачальниками. */
export function comparePrices(lines: PurchaseLine[], by: "restaurant" | "supplier"): PriceCompareRow[] {
  const map = new Map<string, { label: string; unit: string; rows: PurchaseLine[] }>();
  for (const l of lines) {
    const key = `${by === "restaurant" ? l.restaurant_id : l.supplier_id ?? "—"}|${l.unit}`;
    const label = by === "restaurant" ? l.restaurant_name : l.supplier_name ?? "—";
    const e = map.get(key) ?? { label, unit: l.unit, rows: [] };
    e.rows.push(l);
    map.set(key, e);
  }
  return [...map.entries()].map(([key, e]) => {
    const sorted = [...e.rows].sort((a, b) => a.invoice_date.localeCompare(b.invoice_date));
    const prices = sorted.map((r) => dec(r.unit_price));
    const qty = sorted.reduce((a, r) => a.plus(dec(r.quantity)), new Decimal(0));
    const amount = sorted.reduce((a, r) => a.plus(dec(r.line_total)), new Decimal(0));
    return {
      key, label: e.label, unit: e.unit,
      last_price: prices[prices.length - 1],
      last_date: sorted[sorted.length - 1].invoice_date,
      avg_price: qty.isZero() ? new Decimal(0) : amount.div(qty),
      min_price: Decimal.min(...prices),
      max_price: Decimal.max(...prices),
      quantity: qty,
    };
  }).sort((a, b) => a.avg_price.cmp(b.avg_price));
}
