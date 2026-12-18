import { describe, expect, it } from "vitest";
import { monthAfter, receiveTransferInput, transferInput, transferMonth } from "@/lib/transfer-input";

const request_id = "00000000-0000-4000-8000-000000000001";
const source_restaurant_id = "00000000-0000-4000-8000-000000000002";
const destination_restaurant_id = "00000000-0000-4000-8000-000000000003";
const item = { name: "Курка", quantity: "5,2500", unit: "кг", profit_code: "001002", unit_price: "20,125", discount_amount: "1,50" };
const base = { request_id, source_restaurant_id, destination_restaurant_id, transfer_date: "2026-12-18", items: [item] };

describe("restaurant transfers", () => {
  it("keeps numeric values exact and Profit leading zeroes", () => {
    expect(transferInput.parse(base)).toMatchObject({ transfer_number: "", note: "", items: [{ ...item, quantity: "5.2500", unit_price: "20.125", discount_amount: "1.50" }] });
  });
  it("rejects same location, impossible date, invalid unit, fractional pieces and zero", () => {
    for (const bad of [
      { ...base, destination_restaurant_id: source_restaurant_id },
      { ...base, transfer_date: "2026-02-30" },
      { ...base, items: [{ ...item, unit: "ящ" }] },
      { ...base, items: [{ ...item, unit: "шт" }] },
      { ...base, items: [{ ...item, quantity: "0" }] },
      { ...base, items: [] },
    ]) expect(transferInput.safeParse(bad).success).toBe(false);
  });
  it("requires actual quantities for receipt and normalizes decimal commas", () => {
    expect(receiveTransferInput.parse({ id: request_id, actual_quantities: ["5,25", "3"] }).actual_quantities).toEqual(["5.25", "3"]);
    expect(receiveTransferInput.safeParse({ id: request_id }).success).toBe(false);
    expect(receiveTransferInput.safeParse({ id: request_id, actual_quantities: ["5-3"] }).success).toBe(false);
  });
  it("handles month boundaries independently of browser time zone", () => {
    expect(transferMonth.safeParse("2026-13").success).toBe(false);
    expect(monthAfter("2026-12")).toBe("2027-01-01");
  });
});
