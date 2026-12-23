import { kyivDay } from "./invoice-export-date";
import { discountedLineTotal, discountedInvoiceTotal, hasInvoiceDiscount, type MathInput } from "./invoice-math";
import { parseDecimal, sum } from "./money";

export function isManualInvoice(recognition: { manual?: boolean } | null | undefined, hasFiles: boolean) {
  return recognition?.manual === true && !hasFiles;
}
export function manualInvoiceDefaults(invoiceId: string, createdAt: string) {
  return { invoiceNumber: `CC-${invoiceId.toUpperCase()}`, invoiceDate: kyivDay(new Date(createdAt)) };
}
type ManualLine = { article_number?: string; gross_weight?: string; name_raw: string; quantity: string; unit_price: string; line_total: string; discount_amount?: string; discount_percent?: string };
export function prepareManualLines<T extends ManualLine>(items: T[]) {
  return items.flatMap((item, index) => {
    if (![item.name_raw, item.quantity, item.unit_price, item.line_total, item.discount_amount, item.discount_percent, item.gross_weight, item.article_number].some(v => v?.trim())) return [];
    const quantity = parseDecimal(item.quantity);
    const price = parseDecimal(item.unit_price);
    const derived = quantity && price && quantity.gt(0) && price.gte(0)
      ? discountedLineTotal(item) ?? quantity.times(price).toFixed(2) : "";
    return [{ item, index, lineTotal: item.line_total.trim() || derived }];
  });
}
export function manualInvoiceTotal(input: MathInput) {
  if (hasInvoiceDiscount(input)) return discountedInvoiceTotal(input)?.total ?? "";
  const amounts = input.items.map(i => parseDecimal(i.line_total));
  if (!amounts.length || amounts.some(v => !v || v.lt(0))) return "";
  const subtotal = sum(amounts);
  return (input.prices_include_vat === false ? subtotal.plus(parseDecimal(input.vat_amount) ?? 0) : subtotal).toFixed(2);
}
