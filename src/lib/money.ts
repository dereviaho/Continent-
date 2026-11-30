import Decimal from "decimal.js";

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export type Num = string | number | Decimal | null | undefined;

export function dec(v: Num): Decimal {
  if (v === null || v === undefined || v === "") return new Decimal(0);
  try {
    return new Decimal(typeof v === "string" ? v.replace(/\s/g, "").replace(",", ".") : v);
  } catch {
    return new Decimal(0);
  }
}

export function parseDecimal(v: unknown): Decimal | null {
  if (v === null || v === undefined || v === "") return null;
  try {
    const s = typeof v === "string" ? v.replace(/\s/g, "").replace(",", ".") : String(v);
    const d = new Decimal(s);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

export function sum(values: Num[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(dec(v)), new Decimal(0));
}

/** Рядок для збереження в NUMERIC */
export function toDb(v: Num, dp = 2): string {
  return dec(v).toDecimalPlaces(dp).toFixed(dp);
}

const LOCALE_MAP: Record<string, string> = { uk: "uk-UA", ru: "ru-UA", en: "en-GB" };

export function formatMoney(v: Num, locale = "uk", currency = "UAH", dp = 2): string {
  const n = dec(v).toDecimalPlaces(dp).toNumber();
  const s = new Intl.NumberFormat(LOCALE_MAP[locale] ?? "uk-UA", {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  }).format(n);
  return currency === "UAH" ? `${s} ${locale === "en" ? "UAH" : "грн"}` : `${s} ${currency}`;
}

export function formatNumber(v: Num, locale = "uk", maxDp = 3): string {
  return new Intl.NumberFormat(LOCALE_MAP[locale] ?? "uk-UA", { maximumFractionDigits: maxDp }).format(
    dec(v).toNumber(),
  );
}

/** Зміна ціни: різниця та відсоток (2 знаки). */
export function priceChange(prev: Num, next: Num): { diff: Decimal; pct: Decimal; direction: "increase" | "decrease" | "same" } {
  const p = dec(prev);
  const n = dec(next);
  const diff = n.minus(p);
  const pct = p.isZero() ? new Decimal(0) : diff.div(p).times(100).toDecimalPlaces(2);
  return { diff, pct, direction: diff.gt(0) ? "increase" : diff.lt(0) ? "decrease" : "same" };
}

export function formatSignedMoney(v: Num, locale = "uk"): string {
  const d = dec(v);
  return (d.gt(0) ? "+" : "") + formatMoney(d, locale);
}

export function formatPct(v: Num, locale = "uk"): string {
  const d = dec(v);
  return (d.gt(0) ? "+" : "") + formatNumber(d, locale, 2) + "%";
}
