import Link from "next/link";
import { Plus, Search, AlertTriangle } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { buildInvoiceQuery, parseInvoiceFilters, type SearchParams } from "@/lib/invoice-query";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState, ExportLink, Money, PageHeader, Pagination, PaymentBadge, PeriodFilter, StatusBadge } from "@/components/common";
import { Input, Select } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";
import { kyivDay } from "@/lib/invoice-export-date";
import { previousKyivMonth } from "@/lib/profit-export";

const PAGE = 30;
const STATUSES = ["pending_review", "needs_fix", "recognizing", "uploaded", "recognition_error", "confirmed"];

type Row = {
  id: string; invoice_number: string | null; invoice_date: string | null; status: string; payment_status: string; total_amount: string | null;
  paid_amount: string; created_at: string; supplier_name_raw: string | null; is_duplicate_suspect: boolean;
  restaurants: { name: string } | null; suppliers: { name: string; edrpou: string | null } | null;
};

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const { t, locale } = await getT();
  const supabase = await createClient();
  const f = parseInvoiceFilters(sp);
  const orgWide = can(session.role, "viewFinance");

  const { query } = await buildInvoiceQuery(supabase, f);
  const [{ data, count }, { data: restaurants }, { data: suppliers }] = await Promise.all([
    query.range((f.page - 1) * PAGE, f.page * PAGE - 1),
    supabase.from("restaurants").select("id, name").order("sort_order").order("name"),
    supabase.from("suppliers").select("id, name").order("name").limit(1000),
  ]);
  const rows = (data ?? []) as unknown as Row[];

  return (
    <div>
      <PageHeader
        title={t("inv.title")}
        subtitle={`${count ?? 0}`}
        actions={<>
          {can(session.role, "exportData") ? <ExportLink type="invoices" sp={sp} t={t} /> : null}
          <Link href="/invoices/upload" className={buttonVariants()}><Plus /> {t("inv.new")}</Link>
        </>}
      />
      {can(session.role, "exportData") && restaurants?.length ? (
        <details className="mb-4 rounded-xl border border-line bg-white px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">{t("profit.reportTitle")}</summary>
          <p className="mt-2 text-xs text-muted">{t("profit.reportFootnote")}</p>
          <form className="mt-3 flex flex-wrap items-end gap-2" action="/api/export/profit-receipts" method="get">
            <label className="min-w-40 flex-1 text-xs text-muted">
              {t("inv.restaurant")}
              <Select className="mt-1" name="restaurant" defaultValue={f.restaurant ?? (restaurants.length === 1 ? restaurants[0].id : "")} required>
                <option value="">—</option>
                {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            </label>
            <label className="min-w-36 text-xs text-muted">
              {t("an.p.month")}
              <Input className="mt-1" name="month" type="month" defaultValue={previousKyivMonth()} required />
            </label>
            <button type="submit" className={buttonVariants()}>{t("profit.reportDownload")}</button>
          </form>
        </details>
      ) : null}
      {can(session.role, "exportData") && restaurants?.length ? (
        <details className="mb-4 rounded-xl border border-line bg-white px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">{t("inv.xlsxTitleDay")}</summary>
          <p className="mt-2 text-xs text-muted">{t("inv.xlsxDayHint")}</p>
          <form className="mt-3 flex flex-wrap items-end gap-2" action="/api/export/invoice-workbook" method="get">
            <label className="min-w-40 flex-1 text-xs text-muted">
              {t("inv.restaurant")}
              <Select className="mt-1" name="restaurant" defaultValue={f.restaurant ?? (restaurants.length === 1 ? restaurants[0].id : "")} required>
                <option value="">—</option>
                {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            </label>
            <label className="min-w-36 text-xs text-muted">
              {t("inv.date")}
              <Input className="mt-1" name="day" type="date" defaultValue={kyivDay()} required />
            </label>
            <button type="submit" className={buttonVariants()}>{t("inv.xlsxDownload")}</button>
          </form>
        </details>
      ) : null}
      <PeriodFilter base="/invoices" sp={sp} period={f.period} from={f.from} to={f.to} t={t} />

      <details className="group mb-4" open={Boolean(f.q || f.product || f.restaurant || f.supplier || f.status || f.payment || f.amountFrom || f.amountTo) || undefined}>
      <summary className="mb-2 flex cursor-pointer list-none items-center justify-between rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-medium md:hidden">
        <span className="flex items-center gap-2"><Search className="size-4" /> {t("common.search")} · {t("common.filter")}</span>
        <span className="text-muted group-open:rotate-180">▾</span>
      </summary>
      <form className="hidden gap-2 rounded-[var(--radius-card)] border border-line bg-white p-3 group-open:grid sm:grid-cols-2 md:grid lg:grid-cols-6" action="/invoices">
        {["period", "from", "to"].map((k) => (typeof sp[k] === "string" ? <input key={k} type="hidden" name={k} value={sp[k] as string} /> : null))}
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input name="q" defaultValue={f.q} placeholder={t("inv.searchPlaceholder")} className="pl-9" />
        </div>
        <Input name="product" defaultValue={f.product} placeholder={t("inv.product")} />
        {restaurants && restaurants.length > 1 ? (
          <Select name="restaurant" defaultValue={f.restaurant ?? ""}>
            <option value="">{t("inv.restaurant")}: {t("common.all")}</option>
            {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        ) : null}
        <Select name="supplier" defaultValue={f.supplier ?? ""}>
          <option value="">{t("inv.supplier")}: {t("common.all")}</option>
          {(suppliers ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Select name="status" defaultValue={f.status ?? ""}>
          <option value="">{t("inv.status")}: {t("common.all")}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
        </Select>
        {orgWide ? (
          <Select name="payment" defaultValue={f.payment ?? ""}>
            <option value="">{t("inv.paymentStatus")}: {t("common.all")}</option>
            {["unpaid", "partial", "paid"].map((s) => <option key={s} value={s}>{t(`pay.${s}`)}</option>)}
          </Select>
        ) : null}
        <Input name="amount_from" inputMode="decimal" defaultValue={f.amountFrom ?? ""} placeholder={t("inv.amountFrom")} />
        <Input name="amount_to" inputMode="decimal" defaultValue={f.amountTo ?? ""} placeholder={t("inv.amountTo")} />
        <div className="flex gap-2 lg:col-span-2">
          <button className={buttonVariants({ className: "flex-1" })}>{t("common.apply")}</button>
          <Link href="/invoices" className={buttonVariants({ variant: "ghost" })}>{t("common.reset")}</Link>
        </div>
      </form>
      </details>

      <Card className="overflow-hidden">
        {rows.length === 0 ? <EmptyState text={t("inv.empty")} /> : (
          <>
            {/* Таблиця — комп'ютер */}
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>{t("inv.date")}</Th><Th>{t("inv.number")}</Th><Th>{t("inv.supplier")}</Th><Th>{t("inv.restaurant")}</Th>
                    <Th className="text-right">{t("inv.total")}</Th><Th>{t("inv.status")}</Th>{orgWide ? <Th>{t("inv.paymentStatus")}</Th> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <Tr key={r.id}>
                      <Td className="whitespace-nowrap">{formatDate(r.invoice_date ?? r.created_at, locale)}</Td>
                      <Td><Link href={`/invoices/${r.id}`} className="font-medium hover:underline">{r.invoice_number ?? "—"}</Link>
                        {r.is_duplicate_suspect && r.status !== "confirmed" ? <AlertTriangle className="ml-1 inline size-3.5 text-up" /> : null}</Td>
                      <Td className="max-w-64 truncate">{r.suppliers?.name ?? r.supplier_name_raw ?? "—"}</Td>
                      <Td className="whitespace-nowrap">{r.restaurants?.name}</Td>
                      <Td className="text-right font-medium">{r.total_amount ? <Money value={r.total_amount} locale={locale} /> : "—"}</Td>
                      <Td><StatusBadge status={r.status} t={t} /></Td>
                      {orgWide ? <Td>{r.status === "confirmed" ? <PaymentBadge status={r.payment_status} t={t} /> : null}</Td> : null}
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
            {/* Картки — телефон */}
            <ul className="divide-y divide-line md:hidden">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link href={`/invoices/${r.id}`} className="block px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{r.suppliers?.name ?? r.supplier_name_raw ?? t("common.unknown")}</div>
                        <div className="text-xs text-muted">{r.invoice_number ? `№ ${r.invoice_number} · ` : ""}{formatDate(r.invoice_date ?? r.created_at, locale)} · {r.restaurants?.name}</div>
                      </div>
                      <div className="text-right text-sm font-semibold">{r.total_amount ? <Money value={r.total_amount} locale={locale} /> : null}</div>
                    </div>
                    <div className="mt-2 flex gap-1.5">
                      <StatusBadge status={r.status} t={t} />
                      {orgWide && r.status === "confirmed" ? <PaymentBadge status={r.payment_status} t={t} /> : null}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            <Pagination base="/invoices" sp={sp} page={f.page} total={count ?? 0} pageSize={PAGE} t={t} />
          </>
        )}
      </Card>
    </div>
  );
}
