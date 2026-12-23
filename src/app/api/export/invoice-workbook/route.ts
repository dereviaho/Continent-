import { apiRoute, ApiError, dbError } from "@/lib/api";
import { getT } from "@/lib/i18n/server";
import { invoiceLineProfitCode } from "@/lib/invoice-profit-code";
import { validInvoiceExportDay } from "@/lib/invoice-export-date";
import { createClient } from "@/lib/supabase/server";
import { buildWorkbook, type SheetColumn, type SheetDef } from "@/lib/xlsx";
import type { Extraction } from "@/lib/ai/schema";

const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_INVOICES = 400;
const MAX_LINES = 20_000;
const PAGE = 500;
const HEADERS = "id,invoice_number,invoice_date,status,currency,discount_amount,discount_percent,subtotal,vat_amount,total_amount,prices_include_vat,vat_rate,supplier_name_raw,supplier_edrpou_raw,supplier_legal_type,recipient_name,recipient_legal_type,recipient_edrpou,suppliers(name,edrpou),restaurants(name)";
const LINES = "id,invoice_id,line_no,name_raw,article_number,quantity,gross_weight,unit,package_size,package_unit,unit_price,line_total,discount_amount,discount_percent,vat_rate,profit_code,profit_code_set,products(profit_code)";
interface Invoice {
  id: string; invoice_number: string | null; invoice_date: string | null; status: string; currency: string;
  discount_amount?: number | null; discount_percent?: number | null; subtotal: number | null; vat_amount: number | null; total_amount: number | null; prices_include_vat: boolean; vat_rate: number | null;
  supplier_name_raw: string | null; supplier_edrpou_raw: string | null;
  supplier_iban?: string | null; due_date?: string | null;
  supplier_legal_type: string | null; recipient_name: string | null; recipient_legal_type: string | null; recipient_edrpou: string | null;
  suppliers: { name: string; edrpou: string | null } | null; restaurants: { name: string } | null;
  recognition?: { extraction?: Extraction } | null;
}
interface Line {
  id: string; invoice_id: string; line_no: number; name_raw: string; article_number?: string | null;
  quantity: number | string | null; gross_weight?: number | string | null; unit: string | null; unit_price: number | string | null; line_total: number | string | null;
  discount_amount?: number | null; discount_percent?: number | null; package_size: number | string | null; package_unit: string | null; vat_rate: number | string | null;
  profit_code: string | null; profit_code_set: boolean; products: { profit_code: string | null } | null;
}
export const maxDuration = 60;

export const GET = apiRoute({ capability: "exportData", rateLimit: { limit: 30, windowSec: 300, key: "invoice-workbook" } },
  async (req, { session }) => {
    const q = new URL(req.url).searchParams;
    const id = q.get("invoice");
    const day = q.get("day");
    const restaurantId = q.get("restaurant");
    const { t } = await getT();
    const plainError = (status: number, key: string) => new Response(t(key), { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    const single = id !== null;
    if (single ? !ID.test(id) || q.getAll("invoice").length !== 1 || day !== null || restaurantId !== null
      : !day || !validInvoiceExportDay(day) || !restaurantId || !ID.test(restaurantId) || q.getAll("day").length !== 1 || q.getAll("restaurant").length !== 1) {
      return plainError(422, "inv.xlsxSelection");
    }

    const db = await createClient();
    let invoices: Invoice[];
    let label: string;
    if (single) {
      const { data, error } = await db.from("invoices").select(HEADERS + ",recognition,supplier_iban,due_date")
        .eq("organization_id", session.organizationId).eq("id", id).maybeSingle();
      if (error) dbError(error);
      if (!data) throw new ApiError(404, "invoice_not_found");
      invoices = [data as unknown as Invoice];
      label = [invoices[0].restaurants?.name, invoices[0].invoice_date, invoices[0].invoice_number].filter(Boolean).join(" · ");
    } else {
      const { data: r, error: rError } = await db.from("restaurants").select("id,name")
        .eq("organization_id", session.organizationId).eq("id", restaurantId!).maybeSingle();
      if (rError) dbError(rError);
      if (!r) throw new ApiError(404, "not_found");
      const { data, error } = await db.from("invoices").select(HEADERS)
        .eq("organization_id", session.organizationId).eq("restaurant_id", r.id).eq("invoice_date", day!).eq("status", "confirmed")
        .order("invoice_number").order("id").limit(MAX_INVOICES + 1);
      if (error) dbError(error);
      if (data.length > MAX_INVOICES) return plainError(413, "inv.xlsxTooLarge");
      invoices = data as unknown as Invoice[];
      label = r.name + " · " + day;
    }

    const invoiceIds = invoices.filter((i) => i.status === "confirmed").map((i) => i.id);
    const linesByInvoice = new Map<string, Line[]>();
    let lineCount = 0;
    for (let i = 0; i < invoiceIds.length; i += 50) {
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await db.from("invoice_items").select(LINES)
          .eq("organization_id", session.organizationId).in("invoice_id", invoiceIds.slice(i, i + 50))
          .order("invoice_id").order("line_no").order("id").range(offset, offset + PAGE - 1);
        if (error) dbError(error);
        for (const x of data as unknown as Line[]) {
          const group = linesByInvoice.get(x.invoice_id) ?? [];
          group.push(x);
          linesByInvoice.set(x.invoice_id, group);
        }
        lineCount += data.length;
        if (lineCount > MAX_LINES) return plainError(413, "inv.xlsxTooLarge");
        if (data.length < PAGE) break;
      }
    }

    const legal = (kind?: string | null) => kind === "fop" ? t("inv.legalFop") : kind === "tov" ? t("inv.legalTov") : null;
    const headerRows = invoices.map((inv) => ({
      restaurant: inv.restaurants?.name, invoice: inv.invoice_number, date: inv.invoice_date, status: t(`status.${inv.status}`),
      supplier: inv.suppliers?.name ?? inv.supplier_name_raw, supplierCode: inv.suppliers?.edrpou ?? inv.supplier_edrpou_raw,
      supplierType: legal(inv.supplier_legal_type), recipient: inv.recipient_name, recipientCode: inv.recipient_edrpou,
      recipientType: legal(inv.recipient_legal_type), currency: inv.currency, subtotal: inv.subtotal, vat: inv.vat_amount,
      discountAmount: inv.status === "confirmed" ? inv.discount_amount : inv.recognition?.extraction?.discount_amount?.value,
      discountPercent: inv.status === "confirmed" ? inv.discount_percent : inv.recognition?.extraction?.discount_percent?.value,
      taxIncluded: t(inv.prices_include_vat ? "common.yes" : "common.no"), vatRate: inv.vat_rate, total: inv.total_amount,
    }));
    const lineRows = invoices.flatMap<Record<string, unknown>>((inv, i) => {
      const common = { restaurant: headerRows[i].restaurant, invoice: headerRows[i].invoice, date: headerRows[i].date,
        status: headerRows[i].status, supplier: headerRows[i].supplier, currency: headerRows[i].currency };
      if (inv.status === "confirmed") return (linesByInvoice.get(inv.id) ?? []).map((x) => ({
        ...common, line: x.line_no, name: x.name_raw,
        code: invoiceLineProfitCode(x), article: x.article_number,
        quantity: x.quantity, grossWeight: x.gross_weight, unit: x.unit, packageSize: x.package_size, packageUnit: x.package_unit,
        price: x.unit_price, discountAmount: x.discount_amount, discountPercent: x.discount_percent, total: x.line_total, vatRate: x.vat_rate,
      }));
      // Draft OCR is labeled and exported only on the specific invoice, never as a booked receipt.
      return (inv.recognition?.extraction?.items ?? []).map((x, j) => ({
        ...common, line: j + 1, name: x.name?.value, code: null, quantity: x.quantity?.value, unit: x.unit?.value,
        packageSize: x.package_size?.value, packageUnit: x.package_unit?.value, price: x.unit_price?.value,
        discountAmount: x.discount_amount?.value, discountPercent: x.discount_percent?.value,
        total: x.line_total?.value, vatRate: x.vat_rate?.value,
      }));
    });

    const base: SheetColumn[] = [
      { header: t("inv.number"), key: "invoice", type: "text", width: 18 },
      { header: t("inv.date"), key: "date", type: "date" },
      { header: t("inv.restaurant"), key: "restaurant", width: 24 },
      { header: t("inv.supplier"), key: "supplier", width: 35 },
      { header: t("inv.status"), key: "status", width: 22 },
    ];
    const title = t(single ? "inv.xlsxTitleSingle" : "inv.xlsxTitleDay");
    const draft = single && invoices[0].status !== "confirmed";
    const hasDiscount = (rows: { discountAmount?: unknown; discountPercent?: unknown }[]) => rows.some((row) => row.discountAmount != null || row.discountPercent != null);
    const discountColumns = (label: string): SheetColumn[] => [
      { header: t(label) + " · " + t("inv.discountAmount"), key: "discountAmount", type: "number", width: 18 },
      { header: t(label) + " · %", key: "discountPercent", type: "percent", width: 18 },
    ];
    const daySheets = [
      { name: t("inv.title"), columns: [...base,
        { header: t("inv.edrpou"), key: "supplierCode", type: "text" },
        { header: t("inv.supplierLegalType"), key: "supplierType" },
        { header: t("inv.recipientName"), key: "recipient", width: 32 },
        { header: t("inv.recipientEdrpou"), key: "recipientCode", type: "text" },
        { header: t("inv.recipientLegalType"), key: "recipientType" },
        ...(hasDiscount(headerRows) ? discountColumns("inv.documentDiscount") : []),
        { header: t("inv.subtotal"), key: "subtotal", type: "number" },
        { header: t("inv.vat"), key: "vat", type: "number" },
        { header: t("inv.vatRate"), key: "vatRate", type: "percent" },
        { header: t("inv.pricesIncludeVat"), key: "taxIncluded" },
        { header: t("inv.grandTotal"), key: "total", type: "number" },
        { header: t("inv.xlsxCurrency"), key: "currency", width: 12 },
      ], rows: headerRows },
      { name: t("inv.items"), columns: [...base,
        { header: "#", key: "line", type: "number", width: 6 },
        { header: t("inv.itemName"), key: "name", width: 38 },
        { header: t("prod.profitCode"), key: "code", type: "text", width: 17 },
        ...(lineRows.some(row => row.article != null) ? [{ header: t("inv.articleNumber"), key: "article", type: "text" as const, width: 20 }] : []),
        { header: t("inv.qty") + (lineRows.some(row => row.grossWeight != null) ? " / " + t("inv.netWeight") : ""), key: "quantity", type: "number", width: 18 },
        ...(lineRows.some(row => row.grossWeight != null) ? [{ header: t("inv.grossWeight"), key: "grossWeight", type: "number" as const, width: 14 }] : []),
        { header: t("inv.unit"), key: "unit", width: 12 },
        { header: t("prod.packageSize"), key: "packageSize", type: "number", width: 14 },
        { header: t("profit.reportPackageUnit"), key: "packageUnit", width: 16 },
        { header: t("inv.price"), key: "price", type: "number", numFmt: "#,##0.00##" },
        ...(hasDiscount(lineRows) ? discountColumns("inv.lineDiscount") : []),
        { header: t("inv.lineTotal"), key: "total", type: "number" },
        { header: t("inv.vatRate"), key: "vatRate", type: "percent" },
        { header: t("inv.xlsxCurrency"), key: "currency", width: 12 },
      ], rows: lineRows },
    ] satisfies SheetDef[];
    const h = headerRows[0];
    const workbook = await buildWorkbook(title, single ? [{
      name: t("inv.xlsxTitleSingle"),
      columns: daySheets[1].columns.slice(base.length, -1),
      rows: lineRows,
      document: {
        details: [
          { label: t("inv.number"), value: h.invoice, type: "text" },
          { label: t("inv.date"), value: h.date, type: "date" },
          { label: t("inv.restaurant"), value: h.restaurant },
          { label: t("inv.status"), value: h.status },
          { label: t("inv.supplier"), value: h.supplier },
          { label: t("inv.supplierLegalType"), value: h.supplierType },
          { label: t("inv.edrpou"), value: h.supplierCode, type: "text" },
          { label: t("inv.supplierIban"), value: invoices[0].supplier_iban, type: "text" },
          { label: t("inv.recipientName"), value: h.recipient },
          { label: t("inv.recipientLegalType"), value: h.recipientType },
          { label: t("inv.recipientEdrpou"), value: h.recipientCode, type: "text" },
          { label: t("inv.dueDate"), value: invoices[0].due_date, type: "date" },
          { label: t("inv.xlsxCurrency"), value: h.currency },
          { label: t("inv.pricesIncludeVat"), value: h.taxIncluded },
          { label: t("inv.vatRate"), value: h.vatRate, type: "percent" },
        ],
        amounts: [
          ...(h.discountAmount == null ? [] : [{ label: t("inv.documentDiscount") + " · " + t("inv.discountAmount"), value: h.discountAmount, type: "number" as const }]),
          ...(h.discountPercent == null ? [] : [{ label: t("inv.documentDiscount") + " · %", value: h.discountPercent, type: "percent" as const }]),
          { label: t("inv.subtotal"), value: h.subtotal, type: "number" },
          { label: t("inv.vat"), value: h.vat, type: "number" },
          { label: t("inv.grandTotal"), value: h.total, type: "number" },
        ],
      },
    }] : daySheets, single
      ? [session.organizationName, t(draft ? "inv.xlsxDraft" : "inv.xlsxNotProfit")]
      : [session.organizationName, label, t("inv.xlsxDayHint")]);
    await db.rpc("log_action", { p_action: "export", p_entity: "invoice-workbook", p_entity_id: id, p_data: { day, restaurant_id: restaurantId, invoices: invoices.length } });
    const filename = single ? `invoice-${id}.xlsx` : `invoices-${day}-${restaurantId}.xlsx`;
    return new Response(new Uint8Array(workbook), { headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    } });
  });
