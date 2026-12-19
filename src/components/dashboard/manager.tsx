import Link from "next/link";
import { ChevronRight } from "lucide-react";
import Decimal from "decimal.js";
import type { SessionUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { fetchAlerts, fetchInvoiceRows } from "@/lib/analytics";
import { periodRange, toIsoDate } from "@/lib/periods";
import { dec, formatMoney } from "@/lib/money";
import { fillDays, timeSeries } from "@/lib/analytics-core";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader, PriceDelta, StatCard } from "@/components/common";
import { AreaSeries } from "@/components/charts/charts";
import { formatDate } from "@/lib/utils";

export async function ManagerDashboard({ session, denied }: { session: SessionUser; denied: boolean }) {
  const { t, locale } = await getT();
  const supabase = await createClient();
  const month = periodRange("month");
  const week = periodRange("week");
  const today = periodRange("today");

  const [{ data: restaurants }, invoices, alertsMonth, { count: pendingCount }, { count: transferCount }] = await Promise.all([
    supabase.from("restaurants").select("id, name").eq("is_archived", false).order("sort_order").order("name"),
    fetchInvoiceRows(supabase, { from: null, to: null }, true),
    fetchAlerts(supabase, { from: month.from, to: month.to }, "increase"),
    supabase.from("invoices").select("id", { count: "exact", head: true }).neq("status", "confirmed"),
    supabase.from("stock_transfers").select("id", { count: "exact", head: true }).eq("organization_id", session.organizationId),
  ]);

  const inRange = (d: string | null, r: { from: string | null; to: string | null }) => !!d && (!r.from || d >= r.from) && (!r.to || d <= r.to);
  const sumBy = (rows: typeof invoices) => rows.reduce((a, i) => a.plus(dec(i.total_amount)), new Decimal(0));
  const debtOf = (rows: typeof invoices) => rows.reduce((a, i) => a.plus(dec(i.total_amount).minus(dec(i.paid_amount))), new Decimal(0));

  const monthInv = invoices.filter((i) => inRange(i.invoice_date, month));
  const since30 = new Date();
  since30.setDate(since30.getDate() - 30);
  const series = fillDays(timeSeries(
    invoices.filter((i) => i.invoice_date && i.invoice_date >= toIsoDate(since30)).map((i) => ({ date: i.invoice_date!, amount: i.total_amount ?? 0 })),
    "day",
  ), toIsoDate(since30), toIsoDate(new Date()));

  const cards = (restaurants ?? []).map((r) => {
    const rows = invoices.filter((i) => i.restaurant_id === r.id);
    const rowsMonth = rows.filter((i) => inRange(i.invoice_date, month));
    return {
      ...r,
      purchases: sumBy(rowsMonth),
      count: rowsMonth.length,
      debt: debtOf(rows),
      increases: alertsMonth.filter((a) => a.restaurant_id === r.id).length,
    };
  });

  return (
    <div>
      {denied ? <div className="mb-4 rounded-xl bg-up-soft px-4 py-3 text-sm text-up">{t("dash.denied")}</div> : null}
      <PageHeader title={t("dash.title")} subtitle={`${session.organizationName} · ${formatDate(new Date().toISOString(), locale)}`} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label={t("dash.totalPurchases")} value={formatMoney(sumBy(invoices), locale)} hint={t("dash.allTime")} href="/analytics?period=all" />
        <StatCard label={t("dash.today")} value={formatMoney(sumBy(invoices.filter((i) => inRange(i.invoice_date, today))), locale)} href="/analytics?period=today" />
        <StatCard label={t("dash.week")} value={formatMoney(sumBy(invoices.filter((i) => inRange(i.invoice_date, week))), locale)} href="/analytics?period=week" />
        <StatCard label={t("dash.month")} value={formatMoney(sumBy(monthInv), locale)} href="/analytics?period=month" />
        <StatCard label={t("dash.debt")} value={formatMoney(debtOf(invoices), locale)} tone="red" href="/finance" />
        <StatCard label={t("dash.invoiceCount")} value={monthInv.length} hint={`${t("dash.periodHint")} · ${invoices.length} ${t("dash.allTime")}`} href="/invoices?status=confirmed&period=month" />
        <StatCard label={t("dash.priceIncreases")} value={alertsMonth.length} hint={t("dash.periodHint")} tone={alertsMonth.length ? "red" : undefined} href="/analytics?tab=prices&period=month" />
        <StatCard label={t("dash.pending")} value={pendingCount ?? 0} tone={pendingCount ? "yellow" : undefined} href="/invoices?status=pending_review" />
        <StatCard label={t("transfer.title")} value={transferCount ?? "—"} hint={t("dash.allTime")} href="/transfers" />
      </div>

      <h2 className="mb-3 mt-8 text-base font-semibold">{t("dash.restaurants")}</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map((c) => (
          <Link key={c.id} href={`/restaurants/${c.id}`} className="group rounded-[var(--radius-card)] border border-line bg-white p-4 transition hover:border-graphite/30">
            <div className="flex items-center justify-between">
              <div className="truncate font-semibold">{c.name}</div>
              <ChevronRight className="size-4 text-muted transition group-hover:translate-x-0.5" />
            </div>
            <div className="mt-3 text-xl font-semibold tabular">{formatMoney(c.purchases, locale)}</div>
            <div className="text-xs text-muted">{t("rest.purchases")} · {t("dash.periodHint")}</div>
            <dl className="mt-3 space-y-1.5 border-t border-line pt-3 text-xs">
              <div className="flex justify-between gap-2"><dt className="text-muted">{t("rest.invoices")}</dt><dd className="font-medium tabular">{c.count}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">{t("rest.debt")}</dt><dd className={`font-medium tabular ${c.debt.gt(0) ? "text-up" : ""}`}>{formatMoney(c.debt, locale, "UAH", 0)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">{t("rest.increases")}</dt><dd className={`font-medium tabular ${c.increases ? "text-up" : ""}`}>{c.increases}</dd></div>
            </dl>
          </Link>
        ))}
      </div>

      <div className="mt-8 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader><CardTitle>{t("dash.dynamics")}</CardTitle><span className="text-xs text-muted">30 днів</span></CardHeader>
          <CardContent><AreaSeries data={series} /></CardContent>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>{t("dash.recentIncreases")}</CardTitle>
            <Link href="/analytics?tab=prices&period=month" className="text-xs text-muted hover:text-graphite">{t("common.details")}</Link>
          </CardHeader>
          <CardContent className="pt-3">
            {alertsMonth.length === 0 ? <p className="py-8 text-center text-sm text-muted">{t("common.noData")}</p> : (
              <ul className="divide-y divide-line">
                {alertsMonth.slice(0, 8).map((a) => (
                  <li key={a.id}>
                    <Link href={`/invoices/${a.invoice_id}`} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{a.products?.name}</div>
                        <div className="truncate text-xs text-muted">{a.restaurants?.name} · {a.suppliers?.name}</div>
                      </div>
                      <div className="shrink-0 text-right text-sm">
                        <div className="whitespace-nowrap text-xs tabular text-muted">{formatMoney(a.previous_price, locale)} → {formatMoney(a.new_price, locale)}</div>
                        <PriceDelta diff={a.diff} pct={a.diff_pct} locale={locale} compact />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
