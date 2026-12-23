import { describe, expect, it } from "vitest";
import { confirmItemSchema } from "@/lib/validation/invoice";
import { prepareManualLines } from "@/lib/manual-invoice";

const alcohol = { name_raw: "Whisky", quantity: "1", unit: "шт", unit_price: "400", line_total: "400" };
describe("invoice article identifiers", () => {
  it("preserves leading zeros, letters and separators independently from Profit", () => {
    expect(confirmItemSchema.parse({ ...alcohol, article_number: "  00017-AB/2  ", line_profit_code: "00212" }))
      .toMatchObject({ article_number: "00017-AB/2", line_profit_code: "00212", quantity: "1", unit_price: "400" });
  });
  it("distinguishes older clients from intentional clearing", () => {
    expect(confirmItemSchema.parse(alcohol)).not.toHaveProperty("article_number");
    expect(confirmItemSchema.parse({ ...alcohol, article_number: null }).article_number).toBeNull();
    expect(confirmItemSchema.parse({ ...alcohol, article_number: " " }).article_number).toBeNull();
  });
  it("rejects overlong, numeric and multiline identifiers", () => {
    for (const article_number of ["x".repeat(101), 1234, "A\nB", "a\u0000b"]) {
      expect(confirmItemSchema.safeParse({ ...alcohol, article_number }).success).toBe(false);
    }
  });
  it("does not silently discard manual lines where an article has been filled before the other fields", () => {
    const entry = { article_number: "0001", name_raw: "", quantity: "", unit_price: "", line_total: "" };
    expect(prepareManualLines([entry])).toMatchObject([{ item: entry, index: 0, lineTotal: "" }]);
  });
});
