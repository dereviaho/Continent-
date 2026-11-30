import { describe, expect, it } from "vitest";
import { checkInvoiceMath } from "@/lib/invoice-math";

const ok = {
  items: [
    { quantity: "10", unit_price: "150", line_total: "1500" },
    { quantity: "2.5", unit_price: "40", line_total: "100" },
  ],
  subtotal: "1333.33",
  vat_amount: "266.67",
  total_amount: "1600",
  prices_include_vat: true,
};

describe("перевірка математики накладної", () => {
  it("коректна накладна без зауважень", () => {
    expect(checkInvoiceMath(ok)).toEqual([]);
  });
  it("помилка в рядку: кількість × ціна ≠ сума", () => {
    const issues = checkInvoiceMath({ ...ok, items: [{ quantity: "10", unit_price: "150", line_total: "1600" }, ok.items[1]], total_amount: "1700", subtotal: "1416.67", vat_amount: "283.33" });
    expect(issues.some((i) => i.code === "line_total_mismatch" && i.line === 1)).toBe(true);
  });
  it("сума без ПДВ + ПДВ ≠ загальна сума", () => {
    const issues = checkInvoiceMath({ ...ok, vat_amount: "300" });
    expect(issues.map((i) => i.code)).toContain("total_mismatch");
  });
  it("сума позицій не відповідає документу", () => {
    const issues = checkInvoiceMath({ ...ok, total_amount: "1700", subtotal: null, vat_amount: null });
    expect(issues.map((i) => i.code)).toContain("items_sum_mismatch");
  });
  it("ціни без ПДВ: сума позицій = сума без ПДВ", () => {
    const issues = checkInvoiceMath({ ...ok, subtotal: "1600", vat_amount: "320", total_amount: "1920", prices_include_vat: false });
    expect(issues).toEqual([]);
  });
  it("відсутня загальна сума", () => {
    expect(checkInvoiceMath({ ...ok, total_amount: null }).map((i) => i.code)).toEqual(["missing_total"]);
  });
  it("допуск заокруглення", () => {
    expect(checkInvoiceMath({ items: [{ quantity: "3", unit_price: "33.333", line_total: "100" }], total_amount: "100" })).toEqual([]);
  });
});
