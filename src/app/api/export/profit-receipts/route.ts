import { apiRoute, ApiError, dbError } from "@/lib/api";
import { invoiceLineProfitCode } from "@/lib/invoice-profit-code";
import { getT } from "@/lib/i18n/server";
import { aggregateProfitReceipts, confirmedReceiptMonth, normalizeProfitReceipt } from "@/lib/profit-export";
import { createClient } from "@/lib/supabase/server";
import { buildWorkbook, type SheetColumn } from "@/lib/xlsx";

const PAGE = 500;
const LIMIT = 20_000;

interface RawLine {
  invoice_id: string;
  line_no: number;
  name_raw: string;
  unit: string;
  quantity: number | string;
  package_size: number | string | null;
  package_unit: string | null;
  product_id: string | null;
  profit_code: string | null;
  profit_code_set: boolean;
  products: { name: string; profit_code: string | null } | null;
  invoices: {
    invoice_number: string | null;
    invoice_date: string;
    supplier_name_raw: string | null;
    supplier_legal_type: "fop" | "tov" | null;
    recipient_name: string | null;
    recipient_legal_type: "fop" | "tov" | null;
    suppliers: { name: string } | null;
  };
}

export const maxDuration = 60;

export const GET = apiRoute({ capability: "exportData", rateLimit: { limit: 30, windowSec: 300, key: "export" } }, async (req, { session }) => {
  const sp = new URL(req.url).searchParams;
  const month = sp.get("month") ?? "";
  const period = confirmedReceiptMonth(month);
  const restaurantId = sp.get("restaurant") ?? "";
  const { t } = await getT();
  const errorReport = (status: number, code: string) => new Response(t(code), { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  if (!period || sp.getAll("month").length !== 1 || sp.getAll("restaurant").length !== 1 ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(restaurantId)) {
    return errorReport(422, "profit.reportSelection");
  }

  const supabase = await createClient();
  const { data: restaurant, error } = await supabase.from("restaurants").select("id,name")
    .eq("id", restaurantId).eq("organization_id", session.organizationId).maybeSingle();
  if (error) dbError(error);
  if (!restaurant) throw new ApiError(404, "not_found");

  const rows: RawLine[] = [];
  for (let offset = 0; offset <= LIMIT; offset += PAGE) {
    const result = await supabase.from("invoice_items").select(
      "id,invoice_id,line_no,name_raw,product_id,unit,quantity,package_size,package_unit,profit_code,profit_code_set,products(name,profit_code),invoices!inner(invoice_number,invoice_date,supplier_name_raw,supplier_legal_type,recipient_name,recipient_legal_type,suppliers(name))",
    ).eq("organization_id", session.organizationId)
      .eq("invoices.organization_id", session.organizationId).eq("invoices.restaurant_id", restaurant.id)
      .eq("invoices.status", "confirmed").gte("invoices.invoice_date", period.from).lt("invoices.invoice_date", period.until)
      .order("id").range(offset, offset === LIMIT ? offset : offset + PAGE - 1);
    if (result.error) dbError(result.error);
    const batch = result.data as unknown as RawLine[];
    if (offset === LIMIT && batch.length > 0) return errorReport(413, "profit.reportTooLarge");
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }

  const catalogueColumns: SheetColumn[] = [
    { header: t("prod.profitCode"), key: "code", type: "text", width: 16 },
    { header: t("inv.product"), key: "name", width: 40 },
    { header: t("inv.qty"), key: "quantity", type: "number", width: 14 },
    { header: t("inv.unit"), key: "unit", width: 10 },
    { header: t("prod.packageSize"), key: "packageSize", type: "number", width: 16 },
    { header: t("profit.reportPackageUnit"), key: "packageUnit", width: 16 },
    { header: t("inv.status"), key: "codeStatus", width: 21 },
  ];
  const lineColumns: SheetColumn[] = [
    { header: t("inv.date"), key: "date", type: "date" },
    { header: t("inv.number"), key: "invoice", type: "text", width: 16 },
    { header: t("inv.supplier"), key: "supplier", width: 32 },
    ...catalogueColumns,
    { header: t("profit.reportNormalizedQty"), key: "normalizedQuantity", type: "number", width: 20 },
    { header: t("profit.reportNormalizedUnit"), key: "normalizedUnit", width: 18 },
    { header: t("profit.reportQtyWarning"), key: "quantityWarning", width: 46 },
    { header: t("inv.itemName"), key: "nameRaw", width: 40 },
    { header: t("inv.supplierLegalType"), key: "supplierLegalType", width: 18 },
    { header: t("inv.recipientName"), key: "recipient", width: 34 },
    { header: t("inv.recipientLegalType"), key: "recipientLegalType", width: 18 },
  ];

  const legalLabel = (v: string | null) => v === "fop" ? t("inv.legalFop") : v === "tov" ? t("inv.legalTov") : "";
  const lines = rows.map((line) => ({
    code: invoiceLineProfitCode(line), productId: line.product_id,
    name: line.products?.name ?? line.name_raw, nameRaw: line.name_raw,
    unit: line.unit, quantity: line.quantity, packageSize: line.package_size, packageUnit: line.package_unit,
    date: line.invoices.invoice_date, invoice: line.invoices.invoice_number,
    supplier: line.invoices.suppliers?.name ?? line.invoices.supplier_name_raw,
    supplierLegalType: legalLabel(line.invoices.supplier_legal_type),
    recipient: line.invoices.recipient_name,
    recipientLegalType: legalLabel(line.invoices.recipient_legal_type),
    invoiceId: line.invoice_id, lineNo: line.line_no,
  })).sort((a, b) => a.date.localeCompare(b.date) || (a.supplier ?? "").localeCompare(b.supplier ?? "", "uk") ||
    (a.invoice ?? "").localeCompare(b.invoice ?? "") || a.invoiceId.localeCompare(b.invoiceId) || a.lineNo - b.lineNo);

  const warningLabel = (warning: ReturnType<typeof normalizeProfitReceipt>["warning"]) =>
    warning === "unknownPackage" ? t("profit.reportUnknownPackage") : warning === "unknownUnit" ? t("profit.reportUnknownUnit") : "";
  const detailed = lines.map((line) => {
    const conversion = normalizeProfitReceipt(line);
    return { ...line, ...conversion, quantityWarning: warningLabel(conversion.warning) };
  });
  const warnings = detailed.filter((line) => line.warning);
  const labelCodes = <T extends { code: string | null }>(line: T) => ({
    ...line, codeStatus: line.code ? "" : t("profit.reportMissing"),
  });
  const missing = detailed.filter((line) => !line.code);
  const title = t("profit.reportTitle");
  const workbook = await buildWorkbook(title, [
    { name: t("profit.reportTotals"), columns: [
      ...catalogueColumns, { header: t("profit.reportQtyWarning"), key: "quantityWarning", width: 46 },
    ], rows: aggregateProfitReceipts(lines).map((line) => labelCodes({ ...line, quantityWarning: warningLabel(line.warning) })) },
    { name: t("profit.reportLines"), columns: lineColumns, rows: detailed.map(labelCodes) },
    { name: t("profit.reportMissing"), columns: lineColumns, rows: missing.map(labelCodes) },
    { name: t("profit.reportWarnings"), columns: lineColumns, rows: warnings.map(labelCodes) },
  ], [session.organizationName, restaurant.name + " · " + month, t("profit.reportFootnote")]);
  await supabase.rpc("log_action", { p_action: "export", p_entity: "profit-receipts", p_data: { month, restaurant_id: restaurant.id, missing_codes: missing.length } });

  return new Response(new Uint8Array(workbook), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="continent-profit-receipts-' + month + '-' + restaurant.id + '.xlsx"',
      "Cache-Control": "no-store",
    },
  });
});
