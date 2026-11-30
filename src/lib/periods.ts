export type PeriodKey = "today" | "yesterday" | "week" | "month" | "quarter" | "year" | "custom" | "all";
export const PERIODS: PeriodKey[] = ["today", "yesterday", "week", "month", "quarter", "year", "custom"];

function iso(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isIsoDate(s: string | undefined | null): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

/** Діапазон дат (включно) за ключем періоду. Тиждень починається з понеділка. */
export function periodRange(
  period: PeriodKey,
  now = new Date(),
  custom?: { from?: string; to?: string },
): { from: string | null; to: string | null } {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (period) {
    case "today":
      return { from: iso(d), to: iso(d) };
    case "yesterday": {
      const y = new Date(d);
      y.setDate(d.getDate() - 1);
      return { from: iso(y), to: iso(y) };
    }
    case "week": {
      const start = new Date(d);
      const dow = (d.getDay() + 6) % 7;
      start.setDate(d.getDate() - dow);
      return { from: iso(start), to: iso(d) };
    }
    case "month":
      return { from: iso(new Date(d.getFullYear(), d.getMonth(), 1)), to: iso(d) };
    case "quarter": {
      const q = Math.floor(d.getMonth() / 3) * 3;
      return { from: iso(new Date(d.getFullYear(), q, 1)), to: iso(d) };
    }
    case "year":
      return { from: iso(new Date(d.getFullYear(), 0, 1)), to: iso(d) };
    case "custom":
      return {
        from: isIsoDate(custom?.from) ? custom!.from! : null,
        to: isIsoDate(custom?.to) ? custom!.to! : null,
      };
    default:
      return { from: null, to: null };
  }
}

export function parsePeriod(sp: Record<string, string | string[] | undefined>, fallback: PeriodKey = "month") {
  const raw = typeof sp.period === "string" ? sp.period : fallback;
  const period = (PERIODS as string[]).includes(raw) || raw === "all" ? (raw as PeriodKey) : fallback;
  const range = periodRange(period, new Date(), {
    from: typeof sp.from === "string" ? sp.from : undefined,
    to: typeof sp.to === "string" ? sp.to : undefined,
  });
  return { period, ...range };
}

export { iso as toIsoDate };
