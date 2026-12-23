import { describe, expect, it } from "vitest";
import { confirmItemSchema } from "@/lib/validation/invoice";
import { validGrossWeight } from "@/lib/invoice-weight";
import { editorNumericFields } from "@/lib/invoice-editor-values";

const line = { name_raw: "Огірок", quantity: "2,5", unit: "кг", unit_price: "12", line_total: "30" };
describe("gross and net invoice weights", () => {
  it("stores net as quantity and gross separately, with comma decimals", () => {
    expect(confirmItemSchema.parse({ ...line, gross_weight: "3,1" })).toMatchObject({ quantity: "2.5", gross_weight: "3.1" });
    expect(editorNumericFields({ quantity: 2.5, gross_weight: 3.1 })).toEqual({ quantity: "2.5", gross_weight: "3.1" });
  });
  it("supports legacy and non-weight lines and deliberate clearing", () => {
    expect(confirmItemSchema.parse(line)).not.toHaveProperty("gross_weight");
    expect(confirmItemSchema.parse({ ...line, gross_weight: null }).gross_weight).toBeNull();
    expect(confirmItemSchema.safeParse({ ...line, unit: "шт" }).success).toBe(true);
    expect(confirmItemSchema.safeParse({ ...line, unit: "л", gross_weight: "3" }).success).toBe(false);
  });
  it("will not accept impossible net/gross values or precision above stored scale", () => {
    for (const gross of ["0", "2.499", "-1", "3.0001", "NaN", "100000000000"]) {
      expect(validGrossWeight(gross, "2.5", "кг")).toBe(false);
      expect(confirmItemSchema.safeParse({ ...line, gross_weight: gross }).success).toBe(false);
    }
    expect(validGrossWeight("2.5", "2.5", "кг")).toBe(true);
  });
});
