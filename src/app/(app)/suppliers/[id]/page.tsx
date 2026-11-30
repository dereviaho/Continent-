import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import Decimal from "decimal.js";
import { requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { fetchAlerts, fetchPurchaseLines } from "@/lib/analytics";
import { groupBy } from "@/lib/analytics-core";
import { dec, formatMoney, formatNumber } from "@/lib/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Money, PageHeader, PaymentBadge, PriceDelta, StatCard, StatusBadge } from "@/components/common";
import { SupplierEdit } from "@/components/forms/supplier-buttons";
import { formatDate } from "@/lib/utils";

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability("manageSuppliers");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { t, locale } = await getT();
  const supabase = await createClient();
  const { data: s } = await supabase.from("suppliers").select("*").eq("id", id).maybeSingle();
  if (!s) notFound();
  const [{ data: invoices }, lines, alerts] = await Promise.all([
    supabase.from("invoices").select("id, invoice_number, invoice_date, status, payment_status, total_amount, paid_amount, restaurants(name)").eq("supplier_id", id).order("invoice_date", { ascending: false }).limit(200),
    fetchPurchaseLines(supabase, { from: null, to: null, supplier: id }),
    fetchAlerts(supabase, { from: null, to: null, supplier: id }),
  ]);
  const confirmed = (invoices ?? []).filter((i) => i.status === "confirmed");
  const total = confirmed.reduce((a, i) => a.plus(dec(i.total_amount)), new Decimal(0));
  const debt = confirmed.reduce((a, i) => a.plus(dec(i.total_amount).minus(dec(i.paid_amount))), new Decimal(0));
  const products = groupBy(lines, (l) => l.product_id, (l) => l.product_name ?? l.name_raw).slice(0, 15);
  const Info = ({ label, value }: { label: string; value: string | null }) => (
    <div className="flex justify-between gap-3 py-1"><dt className="text-muted">{label}</dt><dd className="text-right">{value || "—"}</dd></div>
  );
  return (
    <div>
      <Link href="/suppliers" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-graphite"><ArrowLeft className="size-4" /> {t("sup.title")}</Link>
      <PageHeader title={s.name} subtitle={s.edrpou ? `${t("inv.edrpou")} ${s.edrpou}` : undefined} actions={<SupplierEdit s={s} />} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label={t("rest.purchases")} value={formatMoney(total, locale)} />
        <StatCard label={t("rest.invoices")} value={confirmed.length} />
        <StatCard label={t("fin.debt")} value={formatMoney(debt, locale)} tone={debt.gt(0) ? "red" : undefined} href={`/invoices?supplier=${id}&payment=unpaid`} />
        <StatCard label={t("dash.priceIncreases")} value={alerts.filter((a) => a.direction === "increase").length} tone="red" />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4">
          <Card><CardHeader><CardTitle>{t("sup.contacts")}</CardTitle></CardHeader><CardContent><dl className="text-sm">
            <Info label={t("sup.contact")} value={s.contact_person} /><Info label={t("sup.phone")} value={s.phone} /><Info label={t("sup.email")} value={s.email} /><Info label={t("sup.address")} value={s.address} />
          </dl></CardContent></Card>
          <Card><CardHeader><CardTitle>{t("sup.bankDetails")}</CardTitle></CardHeader><CardContent><dl className="text-sm">
            <Info label={t("sup.iban")} value={s.iban} /><Info label={t("sup.bank")} value={s.bank_name} /><Info label={t("inv.edrpou")} value={s.edrpou} />
          </dl>{s.notes ? <p className="mt-3 rounded-lg bg-canvas p-3 text-sm">{s.notes}</p> : null}</CardContent></Card>
          <Card><CardHeader><CardTitle>{t("rest.topProducts")}</CardTitle></CardHeader><CardContent>
            <ul className="space-y-1.5 text-sm">{products.map((p) => <li key={p.key} className="flex justify-between gap-2"><Link className="truncate hover:underline" href={`/products/${p.key}`}>{p.label}</Link><span className="tabular text-muted">{formatMoney(p.total, locale)}</span></li>)}</ul>
          </CardContent></Card>
        </div>
        <div className="space-y-4 xl:col-span-2">
          <Card className="overflow-hidden">
            <CardHeader><CardTitle>{t("sup.invoiceHistory")}</CardTitle></CardHeader>
            <CardContent className="px-0">
              <Table>
                <thead><tr><Th>{t("common.date")}</Th><Th>{t("inv.number")}</Th><Th>{t("inv.restaurant")}</Th><Th className="text-right">{t("inv.total")}</Th><Th>{t("inv.status")}</Th></tr></thead>
                <tbody>
                  {(invoices ?? []).map((i) => (
                    <Tr key={i.id}>
                      <Td>{formatDate(i.invoice_date, locale)}</Td>
                      <Td><Link className="font-medium hover:underline" href={`/invoices/${i.id}`}>{i.invoice_number ?? "—"}</Link></Td>
                      <Td>{(i.restaurants as unknown as { name: string } | null)?.name}</Td>
                      <Td className="text-right"><Money value={i.total_amount} locale={locale} /></Td>
                      <Td><div className="flex gap-1"><StatusBadge status={i.status} t={t} />{i.status === "confirmed" ? <PaymentBadge status={i.payment_status} t={t} /> : null}</div></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </CardContent>
          </Card>
          <Card className="overflow-hidden">
            <CardHeader><CardTitle>{t("inv.priceChanges")}</CardTitle></CardHeader>
            <CardContent className="px-0">
              <Table>
                <thead><tr><Th>{t("common.date")}</Th><Th>{t("inv.product")}</Th><Th className="text-right">{t("inv.prevPrice")}</Th><Th className="text-right">{t("inv.newPrice")}</Th><Th className="text-right">{t("inv.diff")}</Th></tr></thead>
                <tbody>
                  {alerts.slice(0, 30).map((a) => (
                    <Tr key={a.id}>
                      <Td>{formatDate(a.invoice_date, locale)}</Td>
                      <Td>{a.products?.name}</Td>
                      <Td className="text-right">{formatMoney(a.previous_price, locale)}</Td>
                      <Td className="text-right">{formatMoney(a.new_price, locale)}/{a.unit}</Td>
                      <Td className="text-right"><PriceDelta diff={a.diff} pct={a.diff_pct} locale={locale} /></Td>
                    </Tr>
                  ))}
                  {!alerts.length ? <tr><Td colSpan={5} className="py-6 text-center text-muted">{t("common.noData")} · {formatNumber(lines.length, locale)}</Td></tr> : null}
                </tbody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
