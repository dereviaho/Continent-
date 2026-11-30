import Decimal from "decimal.js";
import { apiRoute, ApiError } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { categoryName } from "@/lib/i18n/core";
import { buildInvoiceQuery, fetchAll, parseInvoiceFilters } from "@/lib/invoice-query";
import { fetchAlerts, fetchInvoiceRows, fetchPurchaseLines } from "@/lib/analytics";
import { groupBy } from "@/lib/analytics-core";
import { parsePeriod } from "@/lib/periods";
import { buildWorkbook, type SheetDef } from "@/lib/xlsx";
import { dec } from "@/lib/money";

export const maxDuration = 60;

const TYPES = ["invoices", "restaurants", "suppliers", "products", "price-history", "payments", "debts", "finance"] as const;

/** Експорт у XLSX з урахуванням фільтрів сторінки (period/from/to/restaurant/...). */
export const GET = apiRoute<{ type: string }>({ capability: "exportData", rateLimit: { limit: 30, windowSec: 300, key: "export" } }, async (req, { params, session }) => {
  const type = params.type as (typeof TYPES)[number];
  if (!TYPES.includes(type)) throw new ApiError(404, "not_found");
  const { t } = await getT();
  const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
  const supabase = await createClient();
  const { period, from, to } = parsePeriod(sp, type === "invoices" || type === "debts" ? "all" : "month");
  const restaurant = sp.restaurant && /^[0-9a-f-]{36}$/.test(sp.restaurant) ? sp.restaurant : null;
  const f = { from, to, restaurant };
  const meta = [
    `${session.organizationName}${session.isDemoOrg ? " — ТЕСТОВІ ДАНІ" : ""}`,
    `${t("an.period")}: ${from ?? "…"} — ${to ?? "…"} (${t(`an.p.${period}`)})`,
    `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC · ${session.fullName}`,
  ];
  let sheets: SheetDef[] = [];
  let title = "";

  if (type === "invoices") {
    title = t("inv.title");
    const filters = parseInvoiceFilters(sp);
    const { query } = await buildInvoiceQuery(supabase, filters);
    const rows = await fetchAll<Record<string, unknown>>((a, b) => query.range(a, b) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>, 20000);
    sheets = [{
      name: title, totals: ["total_amount", "paid_amount", "debt"],
      columns: [
        { header: t("inv.date"), key: "invoice_date", type: "date" }, { header: t("inv.number"), key: "invoice_number", width: 14 },
        { header: t("inv.supplier"), key: "supplier", width: 34 }, { header: t("inv.edrpou"), key: "edrpou", width: 12 },
        { header: t("inv.restaurant"), key: "restaurant", width: 18 }, { header: t("inv.total"), key: "total_amount", type: "money" },
        { header: t("fin.paid"), key: "paid_amount", type: "money" }, { header: t("fin.remaining"), key: "debt", type: "money" },
        { header: t("inv.status"), key: "status", width: 20 }, { header: t("inv.paymentStatus"), key: "payment", width: 18 },
        { header: t("inv.dueDate"), key: "due_date", type: "date" }, { header: t("inv.accountingComment"), key: "accounting_comment", width: 30 },
      ],
      rows: rows.map((r) => {
        const sup = r.suppliers as { name: string; edrpou: string | null } | null;
        return {
          ...r, supplier: sup?.name ?? r.supplier_name_raw, edrpou: sup?.edrpou, restaurant: (r.restaurants as { name: string } | null)?.name,
          debt: r.status === "confirmed" ? dec(r.total_amount as string).minus(dec(r.paid_amount as string)).toNumber() : null,
          status: t(`status.${r.status}`), payment: r.status === "confirmed" ? t(`pay.${r.payment_status}`) : "",
        };
      }),
    }];
  } else if (type === "price-history") {
    title = t("prod.priceHistory");
    const alerts = await fetchAlerts(supabase, f);
    const lines = await fetchPurchaseLines(supabase, f);
    sheets = [
      { name: t("inv.priceChanges"), columns: [
        { header: t("common.date"), key: "invoice_date", type: "date" }, { header: t("inv.product"), key: "product", width: 32 },
        { header: t("inv.supplier"), key: "supplier", width: 32 }, { header: t("inv.restaurant"), key: "restaurant", width: 18 },
        { header: t("inv.unit"), key: "unit", width: 6 }, { header: t("inv.prevPrice"), key: "previous_price", type: "money" },
        { header: t("inv.newPrice"), key: "new_price", type: "money" }, { header: t("inv.diff"), key: "diff", type: "money" },
        { header: "%", key: "diff_pct", type: "percent", width: 10 }, { header: "", key: "dir", width: 12 },
      ], rows: alerts.map((a) => ({ ...a, product: a.products?.name, supplier: a.suppliers?.name, restaurant: a.restaurants?.name, dir: a.direction === "increase" ? "↑" : "↓" })) },
      { name: t("an.history"), columns: [
        { header: t("common.date"), key: "invoice_date", type: "date" }, { header: t("inv.number"), key: "invoice_number", width: 14 },
        { header: t("inv.product"), key: "product_name", width: 32 }, { header: t("inv.itemName"), key: "name_raw", width: 32 },
        { header: t("inv.supplier"), key: "supplier_name", width: 32 }, { header: t("inv.restaurant"), key: "restaurant_name", width: 18 },
        { header: t("inv.qty"), key: "quantity", type: "number", width: 10 }, { header: t("inv.unit"), key: "unit", width: 6 },
        { header: t("inv.price"), key: "unit_price", type: "money" }, { header: t("inv.lineTotal"), key: "line_total", type: "money" },
      ], rows: lines as unknown as Record<string, unknown>[], totals: ["line_total"] },
    ];
  } else if (type === "payments") {
    title = t("fin.payments");
    const rows = await fetchAll<Record<string, unknown>>((a, b) => {
      let q = supabase.from("payments").select("amount, paid_at, method, comment, invoices!inner(invoice_number, invoice_date, restaurant_id, suppliers(name), restaurants(name))");
      if (from) q = q.gte("paid_at", from);
      if (to) q = q.lte("paid_at", to);
      if (restaurant) q = q.eq("invoices.restaurant_id", restaurant);
      return q.order("paid_at").range(a, b) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>;
    });
    sheets = [{ name: title, totals: ["amount"], columns: [
      { header: t("fin.payDate"), key: "paid_at", type: "date" }, { header: t("inv.number"), key: "number", width: 14 },
      { header: t("inv.date"), key: "inv_date", type: "date" }, { header: t("inv.supplier"), key: "supplier", width: 32 },
      { header: t("inv.restaurant"), key: "restaurant", width: 18 }, { header: t("fin.method"), key: "method_label", width: 18 },
      { header: t("common.comment"), key: "comment", width: 30 }, { header: t("common.amount"), key: "amount", type: "money" },
    ], rows: rows.map((r) => {
      const inv = r.invoices as { invoice_number: string; invoice_date: string; suppliers: { name: string } | null; restaurants: { name: string } | null };
      return { ...r, number: inv.invoice_number, inv_date: inv.invoice_date, supplier: inv.suppliers?.name, restaurant: inv.restaurants?.name, method_label: r.method ? t(`fin.m.${r.method}`) : "" };
    }) }];
  } else if (type === "debts") {
    title = t("fin.debt");
    const inv = (await fetchInvoiceRows(supabase, { from: null, to: null, restaurant }, true)).filter((i) => i.payment_status !== "paid");
    const [{ data: sups }, { data: rests }] = await Promise.all([supabase.from("suppliers").select("id, name, edrpou, iban"), supabase.from("restaurants").select("id, name")]);
    const sMap = new Map((sups ?? []).map((s) => [s.id, s]));
    const rMap = new Map((rests ?? []).map((r) => [r.id, r.name]));
    const bySup = new Map<string, { debt: Decimal; count: number }>();
    for (const i of inv) {
      const k = i.supplier_id ?? "—";
      const e = bySup.get(k) ?? { debt: new Decimal(0), count: 0 };
      e.debt = e.debt.plus(dec(i.total_amount).minus(dec(i.paid_amount)));
      e.count++;
      bySup.set(k, e);
    }
    sheets = [
      { name: t("fin.debtBySupplier"), totals: ["debt"], columns: [
        { header: t("inv.supplier"), key: "name", width: 36 }, { header: t("inv.edrpou"), key: "edrpou", width: 12 }, { header: "IBAN", key: "iban", width: 32 },
        { header: t("rest.invoices"), key: "count", type: "number", width: 10 }, { header: t("fin.debt"), key: "debt", type: "money" },
      ], rows: [...bySup.entries()].map(([k, e]) => ({ name: sMap.get(k)?.name ?? "—", edrpou: sMap.get(k)?.edrpou, iban: sMap.get(k)?.iban, count: e.count, debt: e.debt.toNumber() })) },
      { name: t("fin.unpaidInvoices"), totals: ["total_amount", "paid_amount", "remaining"], columns: [
        { header: t("inv.date"), key: "invoice_date", type: "date" }, { header: t("inv.dueDate"), key: "due_date", type: "date" },
        { header: t("inv.supplier"), key: "supplier", width: 32 }, { header: t("inv.restaurant"), key: "restaurant", width: 18 },
        { header: t("inv.total"), key: "total_amount", type: "money" }, { header: t("fin.paid"), key: "paid_amount", type: "money" },
        { header: t("fin.remaining"), key: "remaining", type: "money" }, { header: t("inv.paymentStatus"), key: "ps", width: 18 },
      ], rows: inv.map((i) => ({ ...i, supplier: sMap.get(i.supplier_id ?? "")?.name, restaurant: rMap.get(i.restaurant_id), remaining: dec(i.total_amount).minus(dec(i.paid_amount)).toNumber(), ps: t(`pay.${i.payment_status}`) })) },
    ];
  } else {
    const lines = await fetchPurchaseLines(supabase, f);
    const groupSheet = (name: string, groups: ReturnType<typeof groupBy>, withQty = false): SheetDef => ({
      name, totals: ["total"], columns: [
        { header: t("common.name"), key: "label", width: 36 }, ...(withQty ? [{ header: t("inv.qty"), key: "quantity", type: "number" as const, width: 12 }] : []),
        { header: t("rest.invoices"), key: "invoices", type: "number" as const, width: 10 }, { header: t("an.purchases"), key: "total", type: "money" as const },
      ], rows: groups.map((g) => ({ label: g.label, quantity: g.quantity.toNumber(), invoices: g.invoices.size, total: g.total.toNumber() })),
    });
    const byRest = groupBy(lines, (l) => l.restaurant_id, (l) => l.restaurant_name);
    const bySup = groupBy(lines, (l) => l.supplier_id, (l) => l.supplier_name ?? "—");
    const byProd = groupBy(lines, (l) => l.product_id, (l) => `${l.product_name ?? l.name_raw} (${l.unit})`);
    const byCat = groupBy(lines, (l) => l.category_id, (l) => categoryName(t, l.category_code, l.category_name));
    if (type === "restaurants") { title = t("an.tab.restaurants"); sheets = [groupSheet(title, byRest)]; }
    else if (type === "suppliers") { title = t("an.tab.suppliers"); sheets = [groupSheet(title, bySup)]; }
    else if (type === "products") { title = t("an.tab.products"); sheets = [groupSheet(title, byProd, true), groupSheet(t("an.tab.categories"), byCat)]; }
    else {
      title = t("fin.title");
      const inv = await fetchInvoiceRows(supabase, f, true);
      const tot = inv.reduce((a, i) => a.plus(dec(i.total_amount)), new Decimal(0));
      const paid = inv.reduce((a, i) => a.plus(dec(i.paid_amount)), new Decimal(0));
      sheets = [
        { name: t("an.tab.overview"), columns: [{ header: t("common.name"), key: "k", width: 36 }, { header: t("common.amount"), key: "v", type: "money" }], rows: [
          { k: t("fin.totalPurchases"), v: tot.toNumber() }, { k: t("fin.paid"), v: paid.toNumber() }, { k: t("fin.debt"), v: tot.minus(paid).toNumber() },
        ] },
        groupSheet(t("an.tab.restaurants"), byRest), groupSheet(t("an.tab.suppliers"), bySup), groupSheet(t("an.tab.categories"), byCat),
      ];
    }
  }

  await supabase.rpc("log_action", { p_action: "export", p_entity: type, p_data: sp });
  const buf = await buildWorkbook(title, sheets, meta);
  const fname = `continent-${type}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fname}"`,
      "Cache-Control": "no-store",
    },
  });
});
