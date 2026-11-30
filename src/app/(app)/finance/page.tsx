import Link from "next/link";
import Decimal from "decimal.js";
import { requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { fetchInvoiceRows } from "@/lib/analytics";
import { fetchAll } from "@/lib/invoice-query";
import { parsePeriod, toIsoDate } from "@/lib/periods";
import { dec, formatMoney } from "@/lib/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ExportLink, PageHeader, PaymentBadge, PeriodFilter, RestaurantFilter, StatCard } from "@/components/common";
import { formatDate } from "@/lib/utils";

type PaymentRow = { id: string; amount: string; paid_at: string; method: string | null; comment: string | null; invoice_id: string;
  invoices: { invoice_number: string | null; restaurant_id: string; suppliers: { name: string } | null; restaurants: { name: string } | null } | null };

export default async function FinancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCapability("viewFinance");
  const sp = await searchParams;
  const { t, locale } = await getT();
  const { period, from, to } = parsePeriod(sp, "month");
  const restaurant = typeof sp.restaurant === "string" && /^[0-9a-f-]{36}$/.test(sp.restaurant) ? sp.restaurant : null;
  const supabase = await createClient();

  const [{ data: restaurants }, { data: suppliers }, periodInv, allInv, payments] = await Promise.all([
    supabase.from("restaurants").select("id, name").order("sort_order"),
    supabase.from("suppliers").select("id, name"),
    fetchInvoiceRows(supabase, { from, to, restaurant }, true),
    fetchInvoiceRows(supabase, { from: null, to: null, restaurant }, true),
    fetchAll<PaymentRow>((a, b) => {
      let q = supabase.from("payments").select("id, amount, paid_at, method, comment, invoice_id, invoices!inner(invoice_number, restaurant_id, suppliers(name), restaurants(name))");
      if (from) q = q.gte("paid_at", from);
      if (to) q = q.lte("paid_at", to);
      if (restaurant) q = q.eq("invoices.restaurant_id", restaurant);
      return q.order("paid_at", { ascending: false }).range(a, b) as unknown as PromiseLike<{ data: PaymentRow[] | null; error: unknown }>;
    }),
  ]);

  const sumT = (rows: typeof allInv) => rows.reduce((a, i) => a.plus(dec(i.total_amount)), new Decimal(0));
  const sumP = (rows: typeof allInv) => rows.reduce((a, i) => a.plus(dec(i.paid_amount)), new Decimal(0));
  const debtRows = allInv.filter((i) => i.payment_status !== "paid");
  const totalDebt = sumT(debtRows).minus(sumP(debtRows));
  const today = toIsoDate(new Date());
  const overdue = debtRows.filter((i) => i.due_date && i.due_date < today);
  const supName = new Map((suppliers ?? []).map((s) => [s.id, s.name]));
  const restName = new Map((restaurants ?? []).map((r) => [r.id, r.name]));

  const bySupplier = new Map<string, { debt: Decimal; count: number; overdue: Decimal }>();
  for (const i of debtRows) {
    const k = i.supplier_id ?? "—";
    const e = bySupplier.get(k) ?? { debt: new Decimal(0), count: 0, overdue: new Decimal(0) };
    const d = dec(i.total_amount).minus(dec(i.paid_amount));
    e.debt = e.debt.plus(d);
    e.count++;
    if (i.due_date && i.due_date < today) e.overdue = e.overdue.plus(d);
    bySupplier.set(k, e);
  }
  const supRows = [...bySupplier.entries()].sort((a, b) => b[1].debt.cmp(a[1].debt));

  return (
    <div>
      <PageHeader title={t("fin.title")} actions={<><ExportLink type="debts" sp={sp} t={t} /><ExportLink type="payments" sp={sp} t={t} className="hidden sm:inline-flex" /><ExportLink type="finance" sp={sp} t={t} className="hidden sm:inline-flex" /></>} />
      <PeriodFilter base="/finance" sp={sp} period={period} from={from} to={to} t={t}
        extra={<RestaurantFilter base="/finance" sp={sp} value={restaurant} restaurants={restaurants ?? []} t={t} />} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label={t("fin.totalPurchases")} value={formatMoney(sumT(periodInv), locale)} hint={t(`an.p.${period}`)} />
        <StatCard label={t("fin.paid")} value={formatMoney(payments.reduce((a, p) => a.plus(dec(p.amount)), new Decimal(0)), locale)} hint={t(`an.p.${period}`)} tone="green" />
        <StatCard label={t("fin.debt")} value={formatMoney(totalDebt, locale)} tone="red" hint={`${t("fin.overdue")}: ${overdue.length}`} />
        <StatCard label={`${t("fin.paidInvoices")} / ${t("fin.partialInvoices")} / ${t("fin.unpaidInvoices")}`}
          value={`${periodInv.filter((i) => i.payment_status === "paid").length} / ${periodInv.filter((i) => i.payment_status === "partial").length} / ${periodInv.filter((i) => i.payment_status === "unpaid").length}`} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader><CardTitle>{t("fin.debtBySupplier")}</CardTitle></CardHeader>
          <CardContent className="px-0">
            <Table>
              <thead><tr><Th>{t("inv.supplier")}</Th><Th className="text-right">{t("rest.invoices")}</Th><Th className="text-right">{t("fin.overdue")}</Th><Th className="text-right">{t("fin.debt")}</Th></tr></thead>
              <tbody>
                {supRows.map(([k, e]) => (
                  <Tr key={k}>
                    <Td><Link className="hover:underline" href={`/invoices?supplier=${k}&status=confirmed`}>{supName.get(k) ?? "—"}</Link></Td>
                    <Td className="text-right">{e.count}</Td>
                    <Td className={`text-right ${e.overdue.gt(0) ? "text-up" : "text-muted"}`}>{formatMoney(e.overdue, locale)}</Td>
                    <Td className="text-right font-semibold text-up">{formatMoney(e.debt, locale)}</Td>
                  </Tr>
                ))}
                {!supRows.length ? <tr><Td colSpan={4} className="py-8 text-center text-muted">{t("common.noData")}</Td></tr> : null}
              </tbody>
            </Table>
          </CardContent>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader><CardTitle>{t("fin.unpaidInvoices")} / {t("fin.partialInvoices")}</CardTitle></CardHeader>
          <CardContent className="max-h-[520px] overflow-y-auto px-0">
            <Table>
              <thead><tr><Th>{t("inv.dueDate")}</Th><Th>{t("inv.supplier")}</Th><Th>{t("inv.restaurant")}</Th><Th className="text-right">{t("fin.remaining")}</Th><Th /></tr></thead>
              <tbody>
                {[...debtRows].sort((a, b) => (a.due_date ?? "9").localeCompare(b.due_date ?? "9")).map((i) => (
                  <Tr key={i.id}>
                    <Td className="whitespace-nowrap">{formatDate(i.due_date, locale)} {i.due_date && i.due_date < today ? <Badge tone="red">{t("fin.overdue")}</Badge> : null}</Td>
                    <Td className="max-w-44 truncate"><Link href={`/invoices/${i.id}`} className="hover:underline">{supName.get(i.supplier_id ?? "") ?? "—"}</Link></Td>
                    <Td>{restName.get(i.restaurant_id)}</Td>
                    <Td className="text-right font-medium">{formatMoney(dec(i.total_amount).minus(dec(i.paid_amount)), locale)}</Td>
                    <Td><PaymentBadge status={i.payment_status} t={t} /></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4 overflow-hidden">
        <CardHeader><CardTitle>{t("fin.payments")}</CardTitle><span className="text-sm text-muted">{payments.length}</span></CardHeader>
        <CardContent className="px-0">
          <Table>
            <thead><tr><Th>{t("fin.payDate")}</Th><Th>{t("inv.number")}</Th><Th>{t("inv.supplier")}</Th><Th>{t("inv.restaurant")}</Th><Th>{t("fin.method")}</Th><Th>{t("common.comment")}</Th><Th className="text-right">{t("common.amount")}</Th></tr></thead>
            <tbody>
              {payments.slice(0, 200).map((p) => (
                <Tr key={p.id}>
                  <Td>{formatDate(p.paid_at, locale)}</Td>
                  <Td><Link className="hover:underline" href={`/invoices/${p.invoice_id}`}>{p.invoices?.invoice_number ?? "—"}</Link></Td>
                  <Td className="max-w-44 truncate">{p.invoices?.suppliers?.name}</Td>
                  <Td>{p.invoices?.restaurants?.name}</Td>
                  <Td className="text-muted">{p.method ? t(`fin.m.${p.method}`) : "—"}</Td>
                  <Td className="max-w-52 truncate text-muted">{p.comment ?? ""}</Td>
                  <Td className="text-right font-medium text-down">{formatMoney(p.amount, locale)}</Td>
                </Tr>
              ))}
              {!payments.length ? <tr><Td colSpan={7} className="py-8 text-center text-muted">{t("common.noData")}</Td></tr> : null}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
