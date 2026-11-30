import Link from "next/link";
import Decimal from "decimal.js";
import { requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { categoryName } from "@/lib/i18n/core";
import { fetchAlerts, fetchInvoiceRows, fetchPurchaseLines } from "@/lib/analytics";
import { comparePrices, fillDays, groupBy, potentialSavings, timeSeries, totalOf } from "@/lib/analytics-core";
import { parsePeriod, toIsoDate } from "@/lib/periods";
import { dec, formatMoney, formatNumber, formatPct } from "@/lib/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Select } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";
import { ExportLink, PageHeader, PeriodFilter, PriceDelta, RestaurantFilter, StatCard } from "@/components/common";
import { AreaSeries, Donut, HBar, StatusBars } from "@/components/charts/charts";
import { cn, formatDate, withParams } from "@/lib/utils";

const TABS = ["overview", "restaurants", "suppliers", "products", "categories", "prices", "savings", "invoices"] as const;
const EXPORT_FOR: Record<string, string> = {
  overview: "finance", restaurants: "restaurants", suppliers: "suppliers", products: "products", categories: "products",
  prices: "price-history", savings: "products", invoices: "invoices",
};

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCapability("viewAnalytics");
  const sp = await searchParams;
  const { t, locale } = await getT();
  const tab = (TABS as readonly string[]).includes(String(sp.tab)) ? (sp.tab as (typeof TABS)[number]) : "overview";
  const { period, from, to } = parsePeriod(sp, "month");
  const restaurant = typeof sp.restaurant === "string" && /^[0-9a-f-]{36}$/.test(sp.restaurant) ? sp.restaurant : null;
  const productId = typeof sp.product === "string" && /^[0-9a-f-]{36}$/.test(sp.product) ? sp.product : null;
  const supabase = await createClient();
  const f = { from, to, restaurant };

  const [{ data: restaurants }, lines, invoicesConfirmed, allInvoices, alerts] = await Promise.all([
    supabase.from("restaurants").select("id, name").order("sort_order").order("name"),
    fetchPurchaseLines(supabase, f),
    fetchInvoiceRows(supabase, f, true),
    tab === "invoices" ? fetchInvoiceRows(supabase, f, false) : Promise.resolve([]),
    fetchAlerts(supabase, f),
  ]);

  const total = totalOf(lines);
  const increases = alerts.filter((a) => a.direction === "increase");
  const decreases = alerts.filter((a) => a.direction === "decrease");
  const gran = period === "year" || period === "all" || period === "quarter" ? "month" : "day";
  let series = timeSeries(invoicesConfirmed.map((i) => ({ date: i.invoice_date!, amount: i.total_amount ?? 0 })), gran);
  if (gran === "day" && from) series = fillDays(series, from, to ?? toIsoDate(new Date()));
  const pct = (v: Decimal) => (total.isZero() ? "0%" : `${v.div(total).times(100).toDecimalPlaces(1).toString()}%`);

  const GroupTable = ({ groups, link }: { groups: ReturnType<typeof groupBy>; link?: (k: string) => string }) => (
    <Table>
      <thead><tr><Th>{t("common.name")}</Th><Th className="text-right">{t("an.purchases")}</Th><Th className="text-right">{t("an.share")}</Th><Th className="text-right">{t("rest.invoices")}</Th></tr></thead>
      <tbody>
        {groups.map((g) => (
          <Tr key={g.key}>
            <Td>{link && g.key !== "—" ? <Link className="hover:underline" href={link(g.key)}>{g.label}</Link> : g.label}</Td>
            <Td className="text-right font-medium">{formatMoney(g.total, locale)}</Td>
            <Td className="text-right text-muted">{pct(g.total)}</Td>
            <Td className="text-right">{g.invoices.size}</Td>
          </Tr>
        ))}
        {!groups.length ? <tr><Td colSpan={4} className="py-8 text-center text-muted">{t("common.noData")}</Td></tr> : null}
      </tbody>
    </Table>
  );

  let body: React.ReactNode;
  if (tab === "overview") {
    const cats = groupBy(lines, (l) => l.category_id, (l) => categoryName(t, l.category_code, l.category_name));
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label={t("an.purchases")} value={formatMoney(total, locale)} />
          <StatCard label={t("rest.invoices")} value={invoicesConfirmed.length} />
          <StatCard label={t("an.avgInvoice")} value={formatMoney(invoicesConfirmed.length ? total.div(invoicesConfirmed.length) : 0, locale)} />
          <StatCard label={t("dash.priceIncreases")} value={`${increases.length} / ${decreases.length}`} hint={`${t("dash.priceIncreases")} / ${t("an.decreases")}`} tone={increases.length ? "red" : undefined} />
        </div>
        <div className="mt-4 grid gap-4 xl:grid-cols-5">
          <Card className="xl:col-span-3"><CardHeader><CardTitle>{t("dash.dynamics")}</CardTitle></CardHeader><CardContent><AreaSeries data={series} /></CardContent></Card>
          <Card className="xl:col-span-2"><CardHeader><CardTitle>{t("an.tab.categories")}</CardTitle></CardHeader><CardContent><Donut data={cats.slice(0, 10).map((c) => ({ label: c.label, total: c.total.toNumber() }))} /></CardContent></Card>
          <Card className="xl:col-span-2"><CardHeader><CardTitle>{t("an.tab.restaurants")}</CardTitle></CardHeader><CardContent><HBar data={groupBy(lines, (l) => l.restaurant_id, (l) => l.restaurant_name).map((g) => ({ label: g.label, total: g.total.toNumber() }))} /></CardContent></Card>
          <Card className="xl:col-span-3"><CardHeader><CardTitle>{t("an.tab.suppliers")}</CardTitle></CardHeader><CardContent><HBar data={groupBy(lines, (l) => l.supplier_id, (l) => l.supplier_name ?? "—").slice(0, 10).map((g) => ({ label: g.label, total: g.total.toNumber() }))} /></CardContent></Card>
        </div>
      </>
    );
  } else if (tab === "restaurants") {
    const groups = groupBy(lines, (l) => l.restaurant_id, (l) => l.restaurant_name);
    body = <div className="grid gap-4 xl:grid-cols-2"><Card><CardContent><HBar data={groups.map((g) => ({ label: g.label, total: g.total.toNumber() }))} /></CardContent></Card><Card className="overflow-hidden"><GroupTable groups={groups} link={(k) => `/restaurants/${k}?period=${period}`} /></Card></div>;
  } else if (tab === "suppliers") {
    const groups = groupBy(lines, (l) => l.supplier_id, (l) => l.supplier_name ?? "—");
    body = <div className="grid gap-4 xl:grid-cols-2"><Card><CardContent><HBar data={groups.slice(0, 15).map((g) => ({ label: g.label, total: g.total.toNumber() }))} /></CardContent></Card><Card className="overflow-hidden"><GroupTable groups={groups} link={(k) => `/suppliers/${k}`} /></Card></div>;
  } else if (tab === "categories") {
    const groups = groupBy(lines, (l) => l.category_id, (l) => categoryName(t, l.category_code, l.category_name));
    body = <div className="grid gap-4 xl:grid-cols-2"><Card><CardContent><Donut data={groups.map((g) => ({ label: g.label, total: g.total.toNumber() }))} /></CardContent></Card><Card className="overflow-hidden"><GroupTable groups={groups} /></Card></div>;
  } else if (tab === "products") {
    const groups = groupBy(lines, (l) => l.product_id, (l) => l.product_name ?? l.name_raw);
    body = (
      <Card className="overflow-hidden">
        <Table>
          <thead><tr><Th>{t("inv.product")}</Th><Th className="text-right">{t("inv.qty")}</Th><Th className="text-right">{t("an.purchases")}</Th><Th className="text-right">{t("an.share")}</Th><Th className="text-right">{t("prod.avgPrice")}</Th></tr></thead>
          <tbody>
            {groups.map((g) => {
              const unit = lines.find((l) => (l.product_id ?? "—") === g.key)?.unit ?? "";
              return (
                <Tr key={g.key}>
                  <Td>{g.key !== "—" ? <Link className="hover:underline" href={`/products/${g.key}`}>{g.label}</Link> : g.label}</Td>
                  <Td className="text-right">{formatNumber(g.quantity, locale)} {unit}</Td>
                  <Td className="text-right font-medium">{formatMoney(g.total, locale)}</Td>
                  <Td className="text-right text-muted">{pct(g.total)}</Td>
                  <Td className="text-right">{g.quantity.isZero() ? "—" : formatMoney(g.total.div(g.quantity), locale)}</Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
    );
  } else if (tab === "prices") {
    // Найбільші підвищення: по товару — максимальне підвищення за період
    const top = new Map<string, (typeof increases)[number]>();
    for (const a of increases) {
      const cur = top.get(a.product_id);
      if (!cur || dec(a.diff_pct).gt(dec(cur.diff_pct))) top.set(a.product_id, a);
    }
    const topList = [...top.values()].sort((a, b) => dec(b.diff_pct).cmp(dec(a.diff_pct)));
    const productOptions = groupBy(lines, (l) => l.product_id, (l) => l.product_name ?? l.name_raw).filter((g) => g.key !== "—");
    const selected = productId ?? productOptions[0]?.key ?? null;
    const sel = lines.filter((l) => l.product_id === selected);
    const AlertTable = ({ rows }: { rows: typeof alerts }) => (
      <Table>
        <thead><tr><Th>{t("common.date")}</Th><Th>{t("inv.product")}</Th><Th>{t("inv.supplier")}</Th><Th>{t("inv.restaurant")}</Th><Th className="text-right">{t("inv.prevPrice")}</Th><Th className="text-right">{t("inv.newPrice")}</Th><Th className="text-right">{t("inv.diff")}</Th></tr></thead>
        <tbody>
          {rows.map((a) => (
            <Tr key={a.id}>
              <Td><Link className="hover:underline" href={`/invoices/${a.invoice_id}`}>{formatDate(a.invoice_date, locale)}</Link></Td>
              <Td><Link className="font-medium hover:underline" href={`/products/${a.product_id}`}>{a.products?.name}</Link></Td>
              <Td className="max-w-48 truncate">{a.suppliers?.name}</Td>
              <Td>{a.restaurants?.name}</Td>
              <Td className="text-right">{formatMoney(a.previous_price, locale)}</Td>
              <Td className="text-right">{formatMoney(a.new_price, locale)}/{a.unit}</Td>
              <Td className="text-right"><PriceDelta diff={a.diff} pct={a.diff_pct} locale={locale} /></Td>
            </Tr>
          ))}
          {!rows.length ? <tr><Td colSpan={7} className="py-8 text-center text-muted">{t("common.noData")}</Td></tr> : null}
        </tbody>
      </Table>
    );
    const CmpTable = ({ rows }: { rows: ReturnType<typeof comparePrices> }) => {
      const min = rows.length ? Decimal.min(...rows.map((r) => r.avg_price)) : new Decimal(0);
      return (
        <Table>
          <thead><tr><Th>{t("common.name")}</Th><Th className="text-right">{t("prod.avgPrice")}</Th><Th className="text-right">{t("prod.lastPrice")}</Th><Th className="text-right">{t("an.spread")}</Th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <Tr key={r.key}>
                <Td className={r.avg_price.eq(min) && rows.length > 1 ? "font-medium text-down" : ""}>{r.label}</Td>
                <Td className="text-right">{formatMoney(r.avg_price, locale)}/{r.unit}</Td>
                <Td className="text-right">{formatMoney(r.last_price, locale)}</Td>
                <Td className={cn("text-right", r.avg_price.gt(min) && "text-up")}>{min.isZero() ? "—" : formatPct(r.avg_price.minus(min).div(min).times(100), locale)}</Td>
              </Tr>
            ))}
            {!rows.length ? <tr><Td colSpan={4} className="py-6 text-center text-muted">{t("common.noData")}</Td></tr> : null}
          </tbody>
        </Table>
      );
    };
    body = (
      <div className="space-y-4">
        <Card className="overflow-hidden"><CardHeader><CardTitle>{t("an.topIncreases")}</CardTitle></CardHeader><CardContent className="px-0"><AlertTable rows={topList.slice(0, 20)} /></CardContent></Card>
        <Card className="overflow-hidden">
          <CardHeader className="flex-wrap">
            <CardTitle>{t("an.priceCompareRestaurants")} / {t("an.priceCompareSuppliers")}</CardTitle>
            <form action="/analytics" className="flex gap-2">
              {Object.entries(sp).map(([k, v]) => (typeof v === "string" && k !== "product" ? <input key={k} type="hidden" name={k} value={v} /> : null))}
              <Select name="product" defaultValue={selected ?? ""} className="h-9 w-64">{productOptions.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</Select>
              <button className={buttonVariants({ size: "sm", variant: "outline", className: "h-9" })}>{t("common.apply")}</button>
            </form>
          </CardHeader>
          <CardContent className="grid gap-4 px-0 xl:grid-cols-2">
            <div><div className="px-5 pb-2 text-xs font-medium text-muted">{t("an.priceCompareRestaurants")}</div><CmpTable rows={comparePrices(sel, "restaurant")} /></div>
            <div><div className="px-5 pb-2 text-xs font-medium text-muted">{t("an.priceCompareSuppliers")}</div><CmpTable rows={comparePrices(sel, "supplier")} /></div>
          </CardContent>
        </Card>
        <Card className="overflow-hidden"><CardHeader><CardTitle>{t("prod.priceHistory")}</CardTitle><span className="text-xs text-muted">{alerts.length}</span></CardHeader><CardContent className="px-0"><AlertTable rows={alerts.slice(0, 100)} /></CardContent></Card>
      </div>
    );
  } else if (tab === "savings") {
    const rows = potentialSavings(lines);
    const sumSavings = rows.reduce((a, r) => a.plus(r.savings), new Decimal(0));
    body = (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <StatCard label={t("an.potentialSavings")} value={formatMoney(sumSavings, locale)} tone="green" />
          <StatCard label={t("an.purchases")} value={formatMoney(total, locale)} hint={total.isZero() ? undefined : `${sumSavings.div(total).times(100).toDecimalPlaces(1)}%`} />
        </div>
        <p className="text-xs text-muted">{t("an.savingsHint")}</p>
        <Card className="overflow-hidden">
          <Table>
            <thead><tr><Th>{t("inv.product")}</Th><Th>{t("inv.supplier")}</Th><Th className="text-right">{t("prod.avgPrice")}</Th><Th>{t("an.bestSupplier")}</Th><Th className="text-right">{t("an.bestPrice")}</Th><Th className="text-right">{t("inv.qty")}</Th><Th className="text-right">{t("an.savings")}</Th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <Tr key={i}>
                  <Td><Link className="font-medium hover:underline" href={`/products/${r.product_id}`}>{r.product_name}</Link></Td>
                  <Td className="max-w-48 truncate">{r.supplier_name}</Td>
                  <Td className="text-right text-up">{formatMoney(r.avg_price, locale)}/{r.unit}</Td>
                  <Td className="max-w-48 truncate">{r.best_supplier}</Td>
                  <Td className="text-right text-down">{formatMoney(r.best_price, locale)}</Td>
                  <Td className="text-right">{formatNumber(r.quantity, locale)}</Td>
                  <Td className="text-right font-semibold text-down">{formatMoney(r.savings, locale)}</Td>
                </Tr>
              ))}
              {!rows.length ? <tr><Td colSpan={7} className="py-8 text-center text-muted">{t("common.noData")}</Td></tr> : null}
            </tbody>
          </Table>
        </Card>
      </div>
    );
  } else {
    const statuses = ["uploaded", "recognizing", "pending_review", "needs_fix", "recognition_error", "confirmed"];
    const colors: Record<string, string> = { uploaded: "#8E97A3", recognizing: "#3B82F6", pending_review: "#EAB308", needs_fix: "#F97316", recognition_error: "#DC2626", confirmed: "#16A34A" };
    const bars = statuses.map((s) => ({ label: t(`status.${s}`), count: allInvoices.filter((i) => i.status === s).length, color: colors[s] }));
    const monthly = timeSeries(invoicesConfirmed.map((i) => ({ date: i.invoice_date!, amount: i.total_amount ?? 0 })), "month");
    body = (
      <div className="grid gap-4 xl:grid-cols-2">
        <Card><CardHeader><CardTitle>{t("an.invoiceStatuses")}</CardTitle><span className="text-sm text-muted">{allInvoices.length}</span></CardHeader><CardContent><StatusBars data={bars} /></CardContent></Card>
        <Card><CardHeader><CardTitle>{t("an.history")}</CardTitle></CardHeader><CardContent><AreaSeries data={monthly} /></CardContent></Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={t("an.title")} actions={<ExportLink type={EXPORT_FOR[tab]} sp={sp} t={t} />} />
      <div className="mb-4 flex gap-1 overflow-x-auto pb-1">
        {TABS.map((x) => (
          <Link key={x} href={withParams("/analytics", sp, { tab: x === "overview" ? null : x, product: null })}
            className={cn("whitespace-nowrap rounded-lg px-3 py-1.5 text-sm", tab === x ? "bg-graphite text-white" : "bg-white hover:bg-line")}>{t(`an.tab.${x}`)}</Link>
        ))}
      </div>
      <PeriodFilter base="/analytics" sp={sp} period={period} from={from} to={to} t={t}
        extra={<RestaurantFilter base="/analytics" sp={sp} value={restaurant} restaurants={restaurants ?? []} t={t} />} />
      {body}
    </div>
  );
}
