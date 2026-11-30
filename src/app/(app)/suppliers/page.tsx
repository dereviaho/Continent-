import Link from "next/link";
import Decimal from "decimal.js";
import { Search } from "lucide-react";
import { requireCapability } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { fetchInvoiceRows } from "@/lib/analytics";
import { dec, formatMoney } from "@/lib/money";
import { normalizeText } from "@/lib/normalize";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, ExportLink, PageHeader } from "@/components/common";
import { SupplierCreate } from "@/components/forms/supplier-buttons";

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireCapability("manageSuppliers");
  const sp = await searchParams;
  const { t, locale } = await getT();
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const supabase = await createClient();
  let query = supabase.from("suppliers").select("id, name, edrpou, phone, contact_person, is_archived").order("is_archived").order("name").limit(1000);
  if (q) {
    const n = normalizeText(q).replace(/[%_,()]/g, "");
    query = query.or(`normalized_name.ilike.%${n}%,edrpou.ilike.%${q.replace(/\D/g, "") || "x"}%`);
  }
  const [{ data: suppliers }, invoices] = await Promise.all([query, fetchInvoiceRows(supabase, { from: null, to: null }, true)]);
  return (
    <div>
      <PageHeader title={t("sup.title")} actions={<>{can(session.role, "exportData") ? <ExportLink type="suppliers" sp={sp} t={t} /> : null}<SupplierCreate /></>} />
      <form className="mb-4 flex gap-2" action="/suppliers">
        <div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><Input name="q" defaultValue={q} placeholder={`${t("common.name")} / ${t("inv.edrpou")}`} className="pl-9" /></div>
        <button className={buttonVariants()}>{t("common.search")}</button>
      </form>
      <Card className="overflow-hidden">
        {!suppliers?.length ? <EmptyState text={t("common.noData")} /> : (
          <Table>
            <thead><tr><Th>{t("common.name")}</Th><Th>{t("inv.edrpou")}</Th><Th>{t("sup.contacts")}</Th><Th className="text-right">{t("rest.invoices")}</Th><Th className="text-right">{t("rest.purchases")}</Th><Th className="text-right">{t("fin.debt")}</Th></tr></thead>
            <tbody>
              {suppliers.map((s) => {
                const rows = invoices.filter((i) => i.supplier_id === s.id);
                const total = rows.reduce((a, i) => a.plus(dec(i.total_amount)), new Decimal(0));
                const debt = rows.reduce((a, i) => a.plus(dec(i.total_amount).minus(dec(i.paid_amount))), new Decimal(0));
                return (
                  <Tr key={s.id} className={s.is_archived ? "opacity-50" : ""}>
                    <Td><Link href={`/suppliers/${s.id}`} className="font-medium hover:underline">{s.name}</Link>{s.is_archived ? <Badge className="ml-2">{t("common.archived")}</Badge> : null}</Td>
                    <Td className="tabular">{s.edrpou ?? "—"}</Td>
                    <Td className="text-muted">{[s.contact_person, s.phone].filter(Boolean).join(" · ") || "—"}</Td>
                    <Td className="text-right">{rows.length}</Td>
                    <Td className="text-right font-medium">{formatMoney(total, locale)}</Td>
                    <Td className={`text-right ${debt.gt(0) ? "text-up" : ""}`}>{formatMoney(debt, locale)}</Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
