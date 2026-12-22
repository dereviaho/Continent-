import { describe, expect, it } from "vitest";
import { editorNumericFields } from "@/lib/invoice-editor-values";
import { checkInvoiceMath } from "@/lib/invoice-math";

describe("confirmed invoice editor numeric input", () => {
  it("normalizes raw JSON numeric values before saving an unchanged total", () => {
    const invoice = editorNumericFields({ total_amount: 354.67, subtotal: 354.67, vat_amount: 0, discount_amount: null });
    const line = editorNumericFields({ quantity: 1, unit_price: 354.67, line_total: 354.67, package_size: null });
    expect(checkInvoiceMath({ ...invoice, items: [{ ...line, unit: "кг" } as typeof line] })).toEqual([]);
    expect(invoice.total_amount.trim()).toBe("354.67");
    expect(invoice.vat_amount).toBe("0");
    expect(line.line_total).toBe("354.67");
    expect(line.package_size).toBe("");
  });

  it("preserves exact decimal text and missing values without rounding", () => {
    expect(editorNumericFields({ amount: "354.6700", quantity: 0, optional: undefined })).toEqual({ amount: "354.6700", quantity: "0", optional: "" });
  });
});
