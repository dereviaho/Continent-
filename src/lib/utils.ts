import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(d: string | null | undefined, locale = "uk"): string {
  if (!d) return "—";
  const date = d.length === 10 ? new Date(d + "T00:00:00") : new Date(d);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(locale === "en" ? "en-GB" : locale === "ru" ? "ru-UA" : "uk-UA", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatDateTime(d: string | null | undefined, locale = "uk"): string {
  if (!d) return "—";
  const date = new Date(d);
  return date.toLocaleString(locale === "en" ? "en-GB" : locale === "ru" ? "ru-UA" : "uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Побудова URL зі зміненими параметрами пошуку. */
export function withParams(base: string, current: Record<string, string | string[] | undefined>, patch: Record<string, string | null | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(current)) if (typeof v === "string" && v) sp.set(k, v);
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || v === "") sp.delete(k);
    else sp.set(k, v);
  }
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}
