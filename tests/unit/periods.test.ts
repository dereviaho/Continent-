import { describe, expect, it } from "vitest";
import { periodRange } from "@/lib/periods";

const now = new Date(2026, 10, 30); // понеділок, 30.11.2026

describe("періоди", () => {
  it("сьогодні / вчора", () => {
    expect(periodRange("today", now)).toEqual({ from: "2026-11-30", to: "2026-11-30" });
    expect(periodRange("yesterday", now)).toEqual({ from: "2026-11-29", to: "2026-11-29" });
  });
  it("тиждень з понеділка, місяць, квартал, рік", () => {
    expect(periodRange("week", new Date(2026, 11, 3))).toEqual({ from: "2026-11-30", to: "2026-12-03" });
    expect(periodRange("month", now).from).toBe("2026-11-01");
    expect(periodRange("quarter", now).from).toBe("2026-10-01");
    expect(periodRange("year", now).from).toBe("2026-01-01");
  });
  it("довільний діапазон з валідацією", () => {
    expect(periodRange("custom", now, { from: "2026-01-05", to: "2026-02-01" })).toEqual({ from: "2026-01-05", to: "2026-02-01" });
    expect(periodRange("custom", now, { from: "bad", to: "2026-02-01" })).toEqual({ from: null, to: "2026-02-01" });
  });
});
