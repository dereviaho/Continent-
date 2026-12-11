import { describe, expect, it } from "vitest";
import { ExtractionSchema, toStrictJsonSchema } from "@/lib/ai/schema";
import { sanitizeExtraction } from "@/lib/ai/sanitize";
import { checkInvoiceMath, discountedInvoiceTotal, discountedLineTotal } from "@/lib/invoice-math";
import { confirmSchema } from "@/lib/validation/invoice";

const line = { quantity: "4", unit_price: "50", line_total: "180", discount_percent: "10", discount_amount: "20" };
const invoice = { items: [line], discount_percent: "5", discount_amount: "9", subtotal: "142.50", vat_amount: "28.50", total_amount: "171", prices_include_vat: true };
const field = (value: string | null = null) => ({ value, confidence: 0.96 });

describe("invoice discounts", () => {
  it("applies each scope only once even if both % and amount are printed", () => {
    expect(discountedLineTotal(line)).toBe("180.00");
    expect(discountedInvoiceTotal(invoice)).toEqual({ subtotal: "142.50", total: "171.00" });
    expect(checkInvoiceMath(invoice)).toEqual([]);
  });
  it("applies the document discount before VAT when prices exclude VAT", () => {
    const net = { ...invoice, prices_include_vat: false, subtotal: "171", vat_amount: "34.20", total_amount: "205.20" };
    expect(discountedInvoiceTotal(net)).toEqual({ subtotal: "171.00", total: "205.20" });
    expect(checkInvoiceMath(net)).toEqual([]);
    expect(discountedInvoiceTotal({ ...net, vat_amount: "" })).toBeNull();
  });
  it("handles 100% and flags overlarge or conflicting discounts", () => {
    expect(discountedLineTotal({ ...line, discount_percent: "100", discount_amount: null })).toBe("0.00");
    expect(discountedLineTotal({ ...line, discount_percent: null, discount_amount: "201" })).toBeNull();
    expect(checkInvoiceMath({ ...invoice, items: [{ ...line, discount_percent: "15" }] })).toContainEqual({ code: "line_discount_invalid", line: 1 });
    expect(checkInvoiceMath({ ...invoice, discount_amount: "18" })).toContainEqual({ code: "invoice_discount_invalid" });
  });
  it("keeps printed OCR prices and totals unchanged and parses explicit discounts", () => {
    const noLegal = { value: null, confidence: 0 };
    const x = ExtractionSchema.parse({
      document_type: "invoice", language: "uk", handwritten: false, supplier_name: field("ТОВ Тест"),
      supplier_legal_type: noLegal, supplier_iban: field(), recipient_legal_type: noLegal, recipient_name: field(),
      recipient_edrpou: field(), supplier_edrpou: field(), invoice_number: field("TEST-01"), invoice_date: field("2026-12-11"),
      subtotal: field("142,50"), vat_amount: field("28,50"), total_amount: field("171,00"), vat_rate: field("20"),
      prices_include_vat: { value: true, confidence: 1 }, discount_amount: field("9,00"),
      items: [{ name: field("Тест"), quantity: field("4"), unit: field("шт"), unit_price: field("50"), line_total: field("180,00"),
        vat_rate: field(), package_size: field(), package_unit: field(), discount_percent: field("10") }],
      doubts: [], overall_confidence: 1,
    });
    const clean = sanitizeExtraction(x);
    expect(clean.discount_amount?.value).toBe("9");
    expect(clean.discount_percent).toBeUndefined();
    expect(clean.items[0].discount_percent?.value).toBe("10");
    expect(clean.items[0].unit_price.value).toBe("50");
    expect(clean.items[0].line_total.value).toBe("180");
    expect(clean.total_amount.value).toBe("171");
    expect(toStrictJsonSchema(ExtractionSchema).required).toContain("discount_amount");
  });
  it("passes manual amounts and percentages through validation, preserving zero and an explicit clear", () => {
    const body = { ...invoice, version: 1, supplier: { name: "test" }, invoice_number: "T", invoice_date: "2026-12-11",
      items: [{ ...line, name_raw: "test", unit: "шт", discount_percent: "10,00" }], discount_percent: null };
    expect(confirmSchema.parse(body)).toMatchObject({ discount_amount: "9", discount_percent: null, items: [{ discount_percent: "10.00" }] });
    expect(confirmSchema.safeParse({ ...body, discount_percent: "100.01" }).success).toBe(false);
    expect(confirmSchema.parse({ ...body, discount_percent: "0" }).discount_percent).toBe("0");
  });
});
