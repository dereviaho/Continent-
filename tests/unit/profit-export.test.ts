import { normalizeUnit } from "@/lib/normalize";
import { describe, expect, it } from "vitest";
import { aggregateProfitReceipts, confirmedReceiptMonth, normalizeProfitReceipt, previousKyivMonth, type ProfitReceiptLine } from "@/lib/profit-export";

const shared: ProfitReceiptLine = {
  code: "000201", productId: "p", name: "Молоко", unit: "л", quantity: "0.1", packageSize: null, packageUnit: null,
};

describe("Profit monthly receipt export", () => {
  it("uses exclusive calendar boundaries, including December and leap February", () => {
    expect(confirmedReceiptMonth("2024-02")).toEqual({ from: "2024-02-01", until: "2024-03-01" });
    expect(confirmedReceiptMonth("2025-12")).toEqual({ from: "2025-12-01", until: "2026-01-01" });
    for (const invalid of ["2026-13", "2026-1", "", "2026-12-01"]) expect(confirmedReceiptMonth(invalid)).toBeNull();
  });
  it("defaults to the previous Kyiv month, even before the next UTC day", () => {
    expect(previousKyivMonth(new Date("2026-03-31T21:05:00Z"))).toBe("2026-03");
    expect(previousKyivMonth(new Date("2026-12-31T21:59:59Z"))).toBe("2026-11");
    expect(previousKyivMonth(new Date("2026-12-31T22:00:00Z"))).toBe("2026-12");
  });
  it("sums precisely by code and unit while retaining packaging distinctions", () => {
    const grouped = aggregateProfitReceipts([
      shared, { ...shared, quantity: "0.2", name: "Молоко інша назва" },
      { ...shared, unit: "шт", quantity: "2" },
      { ...shared, unit: "уп", quantity: "2", packageSize: "6.00", packageUnit: "шт" },
      { ...shared, unit: "уп", quantity: "3", packageSize: 6, packageUnit: "шт" },
      { ...shared, unit: "уп", quantity: "4", packageSize: 12, packageUnit: "шт" },
    ]);
    expect(grouped).toHaveLength(4);
    expect(grouped.find((x) => x.unit === "л")).toMatchObject({ code: "000201", quantity: "0.3" });
    expect(grouped.find((x) => x.packageSize === "6")?.quantity).toBe("5");
    expect(grouped.find((x) => x.packageSize === "12")?.quantity).toBe("4");
  });
  it("normalizes volume and weight separately and retains original counts when conversion is unsafe", () => {
    const bottle = { ...shared, unit: "пляш.", quantity: 3, packageSize: "750", packageUnit: "мл" };
    const grams = { ...shared, unit: "гр.", quantity: "250" };
    expect(normalizeProfitReceipt({ ...bottle, unit: normalizeUnit("пляш."), quantity: 4, packageSize: "0.75", packageUnit: "л" }))
      .toEqual({ normalizedQuantity: "3", normalizedUnit: "л", warning: null });
    expect(normalizeProfitReceipt({ ...shared, unit: "лтр" }).normalizedUnit).toBe("л");
    expect(normalizeProfitReceipt(bottle)).toEqual({ normalizedQuantity: "2.25", normalizedUnit: "л", warning: null });
    expect(normalizeProfitReceipt({ ...bottle, packageUnit: null })).toMatchObject({ normalizedQuantity: null, warning: "unknownPackage" });
    expect(normalizeProfitReceipt({ ...bottle, packageSize: "0" })).toMatchObject({ normalizedQuantity: null, warning: "unknownPackage" });
    expect(normalizeProfitReceipt({ ...bottle, name: "Молоко 750мл", packageSize: null })).toMatchObject({ normalizedQuantity: null, warning: "unknownPackage" });
    expect(normalizeProfitReceipt({ ...bottle, unit: "cup" })).toMatchObject({ normalizedQuantity: null, warning: "unknownUnit" });
    expect(aggregateProfitReceipts([shared, bottle, grams, { ...grams, unit: "кг", quantity: "1" }]))
      .toEqual(expect.arrayContaining([expect.objectContaining({ unit: "л", quantity: "2.35" }), expect.objectContaining({ unit: "кг", quantity: "1.25" })]));
  });
  it("retains unmapped items rather than dropping them or combining unrelated items", () => {
    const grouped = aggregateProfitReceipts([shared, { ...shared, code: null }, { ...shared, code: null, productId: "other" }]);
    expect(grouped.filter((x) => !x.code)).toHaveLength(2);
  });
});
