import Link from "next/link";
import Decimal from "decimal.js";
import { requireCapability } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { fetchAlerts, fetchInvoiceRows } from "@/lib/analytics";
import { parsePeriod } from "@/lib/periods";
import { dec, formatMoney } from "@/lib/money";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ExportLink, PageHeader, PeriodFilter } from "@/components/common";
import { RestaurantCreate, RestaurantEdit } from "@/components/forms/restaurant-buttons";

export default async function RestaurantsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireCapability("viewAllRestaurants");
  const sp = await searchParams;
  const { t, locale } = await getT();
  const { period, from, to } = parsePeriod(sp, "month");
  const supabase = await createClient();
  const [{ data: restaurants }, invoices, allInvoices, alerts, { data: staff }] = await Promise.all([
    supabase.from("restaurants").select("id, name, address, is_archived").order("is_archived").order("sort_order").order("name"),
    fetchInvoiceRows(supabase, { from, to }, true),
    fetchInvoiceRows(supabase, { from: null, to: null }, true),
    fetchAlerts(supabase, { from, to }, "increase"),
    supabase.from("restaurant_users").select("restaurant_id"),
  ]);
  const owner = can(session.role, "manageRestaurants");
  return (
    <div>
      <PageHeader title={t("rest.title")} actions={<>{can(session.role, "exportData") ? <ExportLink type="restaurants" sp={sp} t={t} /> : null}{owner ? <RestaurantCreate /> : null}</>} />
      <PeriodFilter base="/restaurants" sp={sp} period={period} from={from} to={to} t={t} />
      <Card className="overflow-hidden">
        <Table>
          <thead><tr><Th>{t("common.name")}</Th><Th className="text-right">{t("rest.purchases")}</Th><Th className="text-right">{t("rest.invoices")}</Th><Th className="text-right">{t("rest.debt")}</Th><Th className="text-right">{t("rest.increases")}</Th><Th className="text-right">{t("rest.staff")}</Th>{owner ? <Th /> : null}</tr></thead>
          <tbody>
            {(restaurants ?? []).map((r) => {
              const rows = invoices.filter((i) => i.restaurant_id === r.id);
              const debt = allInvoices.filter((i) => i.restaurant_id === r.id).reduce((a, i) => a.plus(dec(i.total_amount).minus(dec(i.paid_amount))), new Decimal(0));
              const inc = alerts.filter((a) => a.restaurant_id === r.id).length;
              return (
                <Tr key={r.id} className={r.is_archived ? "opacity-60" : ""}>
                  <Td>
                    <Link href={`/restaurants/${r.id}?period=${period}`} className="font-medium hover:underline">{r.name}</Link>
                    {r.is_archived ? <Badge className="ml-2">{t("common.archived")}</Badge> : null}
                    {r.address ? <div className="text-xs text-muted">{r.address}</div> : null}
                  </Td>
                  <Td className="text-right font-medium">{formatMoney(rows.reduce((a, i) => a.plus(dec(i.total_amount)), new Decimal(0)), locale)}</Td>
                  <Td className="text-right">{rows.length}</Td>
                  <Td className={`text-right ${debt.gt(0) ? "text-up" : ""}`}>{formatMoney(debt, locale)}</Td>
                  <Td className={`text-right ${inc ? "text-up" : ""}`}>{inc}</Td>
                  <Td className="text-right">{(staff ?? []).filter((s) => s.restaurant_id === r.id).length}</Td>
                  {owner ? <Td className="text-right"><RestaurantEdit r={r} /></Td> : null}
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
