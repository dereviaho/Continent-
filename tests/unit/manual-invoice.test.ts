import { describe, expect, it } from "vitest";
import { isManualInvoice, manualInvoiceDefaults, manualInvoiceTotal, prepareManualLines } from "@/lib/manual-invoice";
import { confirmSchema } from "@/lib/validation/invoice";

describe("manual entry with no paper requisites", () => {
  it("never treats a photo draft, including one saved without AI, as file-free manual entry", () => {
    expect(isManualInvoice({ manual: true }, false)).toBe(true);
    expect(isManualInvoice({ manual: true }, true)).toBe(false);
    expect(isManualInvoice(null, false)).toBe(false);
  });
  it("uses a traceable internal number and Kyiv draft date", () => {
    const a = manualInvoiceDefaults("a001", "2026-12-17T22:15:00Z");
    expect(a).toEqual({ invoiceNumber: "CC-A001", invoiceDate: "2026-12-18" });
    expect(manualInvoiceDefaults("a002", "2026-12-17T22:15:00Z").invoiceNumber).not.toBe(a.invoiceNumber);
  });
  it("ignores unused rows and confirms without a supplier or identifiers, deriving unentered totals", () => {
    const empty = { name_raw: "", quantity: "", unit_price: "", line_total: "", unit: "кг" };
    const selected = prepareManualLines([empty, { ...empty, name_raw: "Оливки", quantity: "2,5", unit_price: "40" }, empty]);
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject({ index: 1, lineTotal: "100.00" });
    const items = selected.map(({ item, lineTotal }) => ({ ...item, line_total: lineTotal }));
    const total = manualInvoiceTotal({ items });
    const body = confirmSchema.parse({
      cash_purchase: true, version: 1, supplier: { name: "", edrpou: null }, supplier_iban: null, recipient_edrpou: null,
      invoice_number: "CC-EXAMPLE", invoice_date: "2026-12-18", prices_include_vat: true, total_amount: total, items,
    });
    expect(body).toMatchObject({ cash_purchase: true, supplier: { name: "", edrpou: null }, total_amount: "100.00" });
  });
  it("keeps explicit totals and still includes line and invoice discounts when totals are blank", () => {
    const rows = prepareManualLines([
      { name_raw: "Product A", quantity: "2", unit_price: "50", line_total: "", discount_percent: "10" },
      { name_raw: "Product B", quantity: "1", unit_price: "100", line_total: "95" },
    ]);
    expect(rows.map(({ lineTotal }) => lineTotal)).toEqual(["90.00", "95"]);
    expect(manualInvoiceTotal({ items: rows.map(({ item, lineTotal }) => ({ ...item, line_total: lineTotal })), discount_amount: "5" })).toBe("180.00");
  });
});
