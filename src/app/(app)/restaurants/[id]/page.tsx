import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import Decimal from "decimal.js";
import { requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { fetchAlerts, fetchInvoiceRows, fetchPurchaseLines } from "@/lib/analytics";
import { groupBy, timeSeries, fillDays } from "@/lib/analytics-core";
import { parsePeriod, toIsoDate } from "@/lib/periods";
import { dec, formatMoney, formatNumber } from "@/lib/money";
import { categoryName } from "@/lib/i18n/core";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { PageHeader, PeriodFilter, PriceDelta, StatCard } from "@/components/common";
import { AreaSeries, Donut, HBar } from "@/components/charts/charts";
import { formatDate } from "@/lib/utils";

export default async function RestaurantPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCapability("viewAllRestaurants");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sp = await searchParams;
  const { t, locale } = await getT();
  const { period, from, to } = parsePeriod(sp, "month");
  const supabase = await createClient();
  const { data: r } = await supabase.from("restaurants").select("id, name, address").eq("id", id).maybeSingle();
  if (!r) notFound();
  const f = { from, to, restaurant: id };
  const [lines, invoices, allInv, alerts, { data: staff }, { count: pending }] = await Promise.all([
    fetchPurchaseLines(supabase, f),
    fetchInvoiceRows(supabase, f, true),
    fetchInvoiceRows(supabase, { from: null, to: null, restaurant: id }, true),
    fetchAlerts(supabase, f),
    supabase.from("restaurant_users").select("users(full_name, position, is_active)").eq("restaurant_id", id),
    supabase.from("invoices").select("id", { count: "exact", head: true }).eq("restaurant_id", id).neq("status", "confirmed"),
  ]);
  const total = invoices.reduce((a, i) => a.plus(dec(i.total_amount)), new Decimal(0));
  const debt = allInv.reduce((a, i) => a.plus(dec(i.total_amount).minus(dec(i.paid_amount))), new Decimal(0));
  const inc = alerts.filter((a) => a.direction === "increase");
  let series = timeSeries(invoices.map((i) => ({ date: i.invoice_date!, amount: i.total_amount ?? 0 })), period === "year" || period === "all" ? "month" : "day");
  if (from && to && period !== "year" && period !== "all") series = fillDays(series, from, to ?? toIsoDate(new Date()));
  const products = groupBy(lines, (l) => l.product_id, (l) => l.product_name ?? l.name_raw).slice(0, 10);
  const suppliers = groupBy(lines, (l) => l.supplier_id, (l) => l.supplier_name ?? "—");
  const cats = groupBy(lines, (l) => l.category_id, (l) => categoryName(t, l.category_code, l.category_name));

  return (
    <div>
      <Link href="/restaurants" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-graphite"><ArrowLeft className="size-4" /> {t("rest.title")}</Link>
      <PageHeader title={r.name} subtitle={r.address ?? undefined} actions={<Link className="text-sm underline" href={`/invoices?restaurant=${id}`}>{t("nav.invoices")}</Link>} />
      <PeriodFilter base={`/restaurants/${id}`} sp={sp} period={period} from={from} to={to} t={t} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label={t("rest.purchases")} value={formatMoney(total, locale)} />
        <StatCard label={t("rest.invoices")} value={invoices.length} />
        <StatCard label={t("rest.debt")} value={formatMoney(debt, locale)} tone={debt.gt(0) ? "red" : undefined} href={`/finance?restaurant=${id}`} />
        <StatCard label={t("rest.increases")} value={inc.length} tone={inc.length ? "red" : undefined} />
        <StatCard label={t("dash.pending")} value={pending ?? 0} tone={pending ? "yellow" : undefined} href={`/invoices?restaurant=${id}&status=pending_review`} />
      </div>
      <div className="mt-5 grid gap-4 xl:grid-cols-2">
        <Card><CardHeader><CardTitle>{t("dash.dynamics")}</CardTitle></CardHeader><CardContent><AreaSeries data={series} /></CardContent></Card>
        <Card><CardHeader><CardTitle>{t("an.tab.categories")}</CardTitle></CardHeader><CardContent><Donut data={cats.map((c) => ({ label: c.label, total: c.total.toNumber() }))} /></CardContent></Card>
        <Card><CardHeader><CardTitle>{t("rest.topProducts")}</CardTitle></CardHeader><CardContent><HBar data={products.map((p) => ({ label: p.label, total: p.total.toNumber() }))} /></CardContent></Card>
        <Card><CardHeader><CardTitle>{t("rest.topSuppliers")}</CardTitle></CardHeader><CardContent><HBar data={suppliers.map((p) => ({ label: p.label, total: p.total.toNumber() }))} /></CardContent></Card>
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2 overflow-hidden">
          <CardHeader><CardTitle>{t("an.tab.prices")}</CardTitle></CardHeader>
          <CardContent className="px-0">
            <Table>
              <thead><tr><Th>{t("common.date")}</Th><Th>{t("inv.product")}</Th><Th>{t("inv.supplier")}</Th><Th className="text-right">{t("inv.prevPrice")}</Th><Th className="text-right">{t("inv.newPrice")}</Th><Th className="text-right">{t("inv.diff")}</Th></tr></thead>
              <tbody>
                {alerts.slice(0, 20).map((a) => (
                  <Tr key={a.id}>
                    <Td>{formatDate(a.invoice_date, locale)}</Td>
                    <Td><Link className="hover:underline" href={`/products/${a.product_id}`}>{a.products?.name}</Link></Td>
                    <Td className="max-w-48 truncate">{a.suppliers?.name}</Td>
                    <Td className="text-right">{formatMoney(a.previous_price, locale)}/{a.unit}</Td>
                    <Td className="text-right">{formatMoney(a.new_price, locale)}</Td>
                    <Td className="text-right"><PriceDelta diff={a.diff} pct={a.diff_pct} locale={locale} /></Td>
                  </Tr>
                ))}
                {!alerts.length ? <tr><Td colSpan={6} className="py-8 text-center text-muted">{t("common.noData")}</Td></tr> : null}
              </tbody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t("rest.staff")}</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {(staff ?? []).map((s, i) => {
                const u = s.users as unknown as { full_name: string; position: string | null; is_active: boolean } | null;
                return <li key={i} className={u?.is_active ? "" : "opacity-50"}><div className="font-medium">{u?.full_name}</div><div className="text-xs text-muted">{u?.position ?? t("role.restaurant_admin")}</div></li>;
              })}
              {!staff?.length ? <li className="text-muted">—</li> : null}
            </ul>
            <div className="mt-4 text-xs text-muted">{t("inv.items")}: {formatNumber(lines.length, locale)}</div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
