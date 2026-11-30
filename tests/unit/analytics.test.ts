import { describe, expect, it } from "vitest";
import { comparePrices, fillDays, groupBy, potentialSavings, timeSeries, type PurchaseLine } from "@/lib/analytics-core";

const base: Omit<PurchaseLine, "item_id" | "supplier_id" | "supplier_name" | "unit_price" | "quantity" | "line_total" | "restaurant_id" | "restaurant_name" | "invoice_date"> = {
  invoice_id: "i", product_id: "p1", product_name: "Картопля", category_id: "c", category_code: "vegetables", category_name: "Овочі",
  invoice_number: "1", name_raw: "Картопля", unit: "кг", prices_include_vat: true,
};
const line = (id: string, sup: string, price: string, qty: string, rest = "r1", date = "2026-11-01"): PurchaseLine => ({
  ...base, item_id: id, invoice_id: `inv-${id}`, supplier_id: sup, supplier_name: sup.toUpperCase(), unit_price: price, quantity: qty,
  line_total: (Number(price) * Number(qty)).toFixed(2), restaurant_id: rest, restaurant_name: rest.toUpperCase(), invoice_date: date,
});

describe("аналітика", () => {
  it("групування й частки", () => {
    const g = groupBy([line("1", "a", "20", "10"), line("2", "b", "18", "5"), line("3", "a", "21", "1")], (l) => l.supplier_id, (l) => l.supplier_name!);
    expect(g[0].key).toBe("a");
    expect(g[0].total.toFixed(2)).toBe("221.00");
    expect(g[0].invoices.size).toBe(2);
  });
  it("потенційна економія: різниця з найдешевшим іншим постачальником × кількість", () => {
    const rows = potentialSavings([line("1", "a", "24", "10"), line("2", "b", "18", "5")]);
    expect(rows).toHaveLength(1);
    expect(rows[0].supplier_name).toBe("A");
    expect(rows[0].best_supplier).toBe("B");
    expect(rows[0].savings.toFixed(2)).toBe("60.00");
  });
  it("не порівнює різні одиниці чи умови ПДВ", () => {
    const l2 = { ...line("2", "b", "1", "5"), unit: "шт" };
    const l3 = { ...line("3", "c", "1", "5"), prices_include_vat: false };
    expect(potentialSavings([line("1", "a", "24", "10"), l2, l3])).toHaveLength(0);
  });
  it("порівняння цін між ресторанами", () => {
    const rows = comparePrices([line("1", "a", "20", "10", "r1"), line("2", "a", "24", "10", "r2", "2026-11-05"), line("3", "a", "22", "10", "r2", "2026-11-10")], "restaurant");
    expect(rows[0].label).toBe("R1");
    expect(rows[1].last_price.toString()).toBe("22");
    expect(rows[1].avg_price.toString()).toBe("23");
  });
  it("часові ряди і заповнення днів", () => {
    const s = timeSeries([{ date: "2026-11-01", amount: "10.10" }, { date: "2026-11-01", amount: "0.20" }, { date: "2026-11-03", amount: 5 }], "day");
    expect(s).toEqual([{ date: "2026-11-01", total: 10.3 }, { date: "2026-11-03", total: 5 }]);
    expect(fillDays(s, "2026-11-01", "2026-11-03").map((x) => x.total)).toEqual([10.3, 0, 5]);
    expect(timeSeries([{ date: "2026-11-01", amount: 1 }, { date: "2026-11-20", amount: 2 }], "month")).toEqual([{ date: "2026-11", total: 3 }]);
  });
});
