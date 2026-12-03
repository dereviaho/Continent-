import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { categoryName } from "@/lib/i18n/core";
import { fetchAlerts, fetchPurchaseLines } from "@/lib/analytics";
import { comparePrices, totalOf } from "@/lib/analytics-core";
import { parsePeriod } from "@/lib/periods";
import { formatMoney, formatNumber } from "@/lib/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { PageHeader, PeriodFilter, PriceDelta, StatCard } from "@/components/common";
import { PriceLines } from "@/components/charts/charts";
import { ProductEdit } from "@/components/forms/product-buttons";
import { formatDate } from "@/lib/utils";

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCapability("manageProducts");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sp = await searchParams;
  const { t, locale } = await getT();
  const { period, from, to } = parsePeriod(sp, "year");
  const supabase = await createClient();
  const { data: p } = await supabase.from("products").select("*, product_categories(code, name)").eq("id", id).maybeSingle();
  if (!p) notFound();
  const [{ data: cats }, { data: aliases }, lines, alerts] = await Promise.all([
    supabase.from("product_categories").select("id, code, name").eq("is_archived", false).order("sort_order"),
    supabase.from("product_aliases").select("id, alias, suppliers(name)").eq("product_id", id).order("alias"),
    fetchPurchaseLines(supabase, { from, to, product: id }),
    fetchAlerts(supabase, { from, to, product: id }),
  ]);

  // Динаміка: дата × постачальник (лише основна одиниця товару)
  const main = lines.filter((l) => l.unit === p.base_unit);
  const series = [...new Set(main.map((l) => l.supplier_name ?? "—"))];
  const byDate = new Map<string, Record<string, number | string | null>>();
  for (const l of main) {
    const row = byDate.get(l.invoice_date) ?? { date: l.invoice_date };
    row[l.supplier_name ?? "—"] = Number(l.unit_price);
    byDate.set(l.invoice_date, row);
  }
  const chart = [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const bySupplier = comparePrices(lines, "supplier");
  const byRestaurant = comparePrices(lines, "restaurant");
  const cat = p.product_categories as { code: string | null; name: string } | null;

  const CompareTable = ({ rows, title }: { rows: ReturnType<typeof comparePrices>; title: string }) => (
    <Card className="overflow-hidden">
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="px-0">
        <Table>
          <thead><tr><Th>{t("common.name")}</Th><Th className="text-right">{t("prod.lastPrice")}</Th><Th className="text-right">{t("prod.avgPrice")}</Th><Th className="text-right">{t("prod.minPrice")}</Th><Th className="text-right">{t("inv.qty")}</Th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <Tr key={r.key}>
                <Td className={i === 0 && rows.length > 1 ? "font-medium text-down" : ""}>{r.label}</Td>
                <Td className="text-right">{formatMoney(r.last_price, locale)}/{r.unit}<div className="text-xs text-muted">{formatDate(r.last_date, locale)}</div></Td>
                <Td className="text-right">{formatMoney(r.avg_price, locale)}</Td>
                <Td className="text-right">{formatMoney(r.min_price, locale)}</Td>
                <Td className="text-right">{formatNumber(r.quantity, locale)} {r.unit}</Td>
              </Tr>
            ))}
            {!rows.length ? <tr><Td colSpan={5} className="py-6 text-center text-muted">{t("common.noData")}</Td></tr> : null}
          </tbody>
        </Table>
      </CardContent>
    </Card>
  );

  return (
    <div>
      <Link href="/products" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-graphite"><ArrowLeft className="size-4" /> {t("prod.title")}</Link>
      <PageHeader title={p.name} subtitle={`${categoryName(t, cat?.code, cat?.name)} · ${p.base_unit}${p.attributes ? ` · ${p.attributes}` : ""}`}
        actions={<ProductEdit p={{ id: p.id, name: p.name, category_id: p.category_id, base_unit: p.base_unit, package_size: p.package_size, package_unit: p.package_unit, attributes: p.attributes, profit_code: p.profit_code, is_archived: p.is_archived }} cats={cats ?? []} />} />
      {p.profit_code ? <p className="mb-3 break-all text-sm text-muted">{t("prod.profitCode")}: {p.profit_code}</p> : null}
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label={t("prod.currentPrice")} value={p.current_price ? `${formatMoney(p.current_price, locale)}/${p.base_unit}` : "—"} hint={formatDate(p.current_price_date, locale)} />
        <StatCard label={t("dash.priceIncreases")} value={alerts.filter((a) => a.direction === "increase").length} tone="red" />
        <StatCard label={t("an.decreases")} value={alerts.filter((a) => a.direction === "decrease").length} tone="green" />
        <StatCard label={t("rest.purchases")} value={formatMoney(totalOf(lines), locale)} />
      </div>
      <PeriodFilter base={`/products/${id}`} sp={sp} period={period} from={from} to={to} t={t} />
      <Card className="mb-4">
        <CardHeader><CardTitle>{t("prod.priceDynamics")}</CardTitle></CardHeader>
        <CardContent><PriceLines data={chart} series={series} unit={p.base_unit} /></CardContent>
      </Card>
      <div className="grid gap-4 xl:grid-cols-2">
        <CompareTable rows={bySupplier} title={t("prod.bySupplier")} />
        <CompareTable rows={byRestaurant} title={t("prod.byRestaurant")} />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="overflow-hidden xl:col-span-2">
          <CardHeader><CardTitle>{t("prod.priceHistory")}</CardTitle></CardHeader>
          <CardContent className="px-0">
            <Table>
              <thead><tr><Th>{t("common.date")}</Th><Th>{t("inv.supplier")}</Th><Th>{t("inv.restaurant")}</Th><Th className="text-right">{t("inv.price")}</Th><Th className="text-right">{t("inv.diff")}</Th></tr></thead>
              <tbody>
                {[...lines].reverse().slice(0, 50).map((l) => {
                  const a = alerts.find((x) => x.invoice_id === l.invoice_id && Number(x.new_price) === Number(l.unit_price));
                  return (
                    <Tr key={l.item_id}>
                      <Td><Link className="hover:underline" href={`/invoices/${l.invoice_id}`}>{formatDate(l.invoice_date, locale)}</Link></Td>
                      <Td className="max-w-48 truncate">{l.supplier_name}</Td>
                      <Td>{l.restaurant_name}</Td>
                      <Td className="text-right">{formatMoney(l.unit_price, locale)}/{l.unit}</Td>
                      <Td className="text-right">{a ? <PriceDelta diff={a.diff} pct={a.diff_pct} locale={locale} /> : <span className="text-muted">—</span>}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t("prod.aliases")}</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-1.5 text-sm">
              {(aliases ?? []).map((a) => <li key={a.id}>{a.alias} <span className="text-xs text-muted">{(a.suppliers as unknown as { name: string } | null)?.name ?? ""}</span></li>)}
              {!aliases?.length ? <li className="text-muted">—</li> : null}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
