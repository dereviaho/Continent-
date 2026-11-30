import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, FileX2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, withParams } from "@/lib/utils";
import type { TFunction } from "@/lib/i18n/core";
import { formatMoney, formatPct, formatSignedMoney, type Num } from "@/lib/money";

export function PageHeader({ title, subtitle, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function StatCard({ label, value, hint, tone, href }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "red" | "green" | "yellow"; href?: string }) {
  const body = (
    <div className={cn("h-full rounded-[var(--radius-card)] border border-line bg-white p-4 transition", href && "hover:border-graphite/30")}>
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className={cn("mt-2 text-lg font-semibold tracking-tight tabular sm:text-2xl", tone === "red" && "text-up", tone === "green" && "text-down", tone === "yellow" && "text-yellow-700")}>{value}</div>
      {hint ? <div className="mt-1 text-xs text-muted">{hint}</div> : null}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

const STATUS_TONE: Record<string, "neutral" | "blue" | "yellow" | "green" | "orange" | "red"> = {
  uploaded: "neutral",
  recognizing: "blue",
  pending_review: "yellow",
  confirmed: "green",
  needs_fix: "orange",
  recognition_error: "red",
};

export function StatusBadge({ status, t }: { status: string; t: TFunction }) {
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{t(`status.${status}`)}</Badge>;
}

export function PaymentBadge({ status, t }: { status: string; t: TFunction }) {
  const tone = status === "paid" ? "green" : status === "partial" ? "yellow" : "red";
  return <Badge tone={tone}>{t(`pay.${status}`)}</Badge>;
}

/** Зміна ціни: підвищення — червоним, зниження — зеленим. */
export function PriceDelta({ diff, pct, locale, compact }: { diff: Num; pct: Num; locale: string; compact?: boolean }) {
  const up = Number(diff) > 0;
  const down = Number(diff) < 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-1 font-medium tabular", up && "text-up", down && "text-down")}>
      {up || down ? <Icon className="size-3.5" /> : null}
      {compact ? formatPct(pct, locale) : `${formatSignedMoney(diff, locale)} (${formatPct(pct, locale)})`}
    </span>
  );
}

export function Money({ value, locale, className }: { value: Num; locale: string; className?: string }) {
  return <span className={cn("tabular whitespace-nowrap", className)}>{formatMoney(value, locale)}</span>;
}

export function EmptyState({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center text-sm text-muted">
      <FileX2 className="size-8 text-line" />
      <p>{text}</p>
      {action}
    </div>
  );
}

const PERIOD_KEYS = ["today", "yesterday", "week", "month", "quarter", "year", "all"] as const;

/** Фільтр періоду: посилання + довільний діапазон (працює без JS). */
export function PeriodFilter({ base, sp, period, from, to, t, extra }: {
  base: string; sp: Record<string, string | string[] | undefined>; period: string; from: string | null; to: string | null; t: TFunction; extra?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 xl:flex-row xl:flex-wrap xl:items-center xl:justify-between">
      <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {PERIOD_KEYS.map((p) => (
          <Link key={p} href={withParams(base, sp, { period: p, from: null, to: null, page: null })}
            className={cn("whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition", period === p ? "bg-graphite text-white" : "bg-white text-graphite hover:bg-line")}>
            {t(`an.p.${p}`)}
          </Link>
        ))}
      </div>
      <form className="flex flex-wrap items-center gap-2" action={base}>
        {Object.entries(sp).map(([k, v]) => (typeof v === "string" && !["period", "from", "to", "page"].includes(k) ? <input key={k} type="hidden" name={k} value={v} /> : null))}
        <input type="hidden" name="period" value="custom" />
        <input type="date" name="from" defaultValue={period === "custom" ? from ?? "" : ""} aria-label={t("common.from")} className="h-9 rounded-lg border border-line bg-white px-2 text-sm" />
        <span className="text-muted">—</span>
        <input type="date" name="to" defaultValue={period === "custom" ? to ?? "" : ""} aria-label={t("common.to")} className="h-9 rounded-lg border border-line bg-white px-2 text-sm" />
        <button className="h-9 rounded-lg border border-line bg-white px-3 text-sm hover:bg-canvas">{t("common.apply")}</button>
      </form>
      {extra}
    </div>
  );
}

/** Окремий фільтр за рестораном (зберігає інші параметри). */
export function RestaurantFilter({ base, sp, value, restaurants, t }: { base: string; sp: Record<string, string | string[] | undefined>; value: string | null; restaurants: { id: string; name: string }[]; t: TFunction }) {
  return (
    <form action={base} className="flex items-center gap-2">
      {Object.entries(sp).map(([k, v]) => (typeof v === "string" && k !== "restaurant" && k !== "page" ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <select name="restaurant" defaultValue={value ?? ""} className="h-9 rounded-lg border border-line bg-white px-2 text-sm" aria-label={t("inv.restaurant")}>
        <option value="">{t("inv.restaurant")}: {t("common.all")}</option>
        {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      <button className="h-9 rounded-lg border border-line bg-white px-3 text-sm hover:bg-canvas">{t("common.apply")}</button>
    </form>
  );
}

export function Pagination({ base, sp, page, total, pageSize, t }: { base: string; sp: Record<string, string | string[] | undefined>; page: number; total: number; pageSize: number; t: TFunction }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-2 px-5 py-3 text-sm text-muted">
      <span>{t("common.page")} {page} / {pages}</span>
      <div className="flex gap-2">
        {page > 1 ? <Link className="rounded-lg border border-line bg-white px-3 py-1.5 hover:bg-canvas" href={withParams(base, sp, { page: String(page - 1) })}>{t("common.prev")}</Link> : null}
        {page < pages ? <Link className="rounded-lg border border-line bg-white px-3 py-1.5 hover:bg-canvas" href={withParams(base, sp, { page: String(page + 1) })}>{t("common.next")}</Link> : null}
      </div>
    </div>
  );
}

export function ExportLink({ type, sp, t, className }: { type: string; sp: Record<string, string | string[] | undefined>; t: TFunction; className?: string }) {
  return (
    <a href={withParams(`/api/export/${type}`, sp, { page: null })}
      className={cn("inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-medium hover:bg-canvas", className)}>
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></svg>
      {t("common.export")}
    </a>
  );
}
