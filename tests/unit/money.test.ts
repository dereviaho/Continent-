import { describe, expect, it } from "vitest";
import { dec, formatMoney, parseDecimal, priceChange, sum, toDb } from "@/lib/money";

describe("money (Decimal, без float)", () => {
  it("приклад зі специфікації: 150 → 175 грн = +25 грн, +16,67%", () => {
    const c = priceChange("150", "175");
    expect(c.diff.toFixed(2)).toBe("25.00");
    expect(c.pct.toFixed(2)).toBe("16.67");
    expect(c.direction).toBe("increase");
  });
  it("зниження ціни", () => {
    const c = priceChange("200", "180");
    expect(c.direction).toBe("decrease");
    expect(c.pct.toFixed(2)).toBe("-10.00");
  });
  it("точна сума без похибок float (0.1 + 0.2)", () => {
    expect(sum(["0.1", "0.2"]).toString()).toBe("0.3");
    expect(toDb(sum(["1250.10", "0.20", "333.33"]))).toBe("1583.63");
  });
  it("розбір чисел з комою та пробілами", () => {
    expect(parseDecimal("1 250,50")?.toString()).toBe("1250.5");
    expect(parseDecimal("abc")).toBeNull();
    expect(dec(null).toString()).toBe("0");
  });
  it("форматування гривні", () => {
    expect(formatMoney("1250.5", "uk").replace(/\s/g, " ")).toMatch(/1 250,50 грн/);
  });
});
