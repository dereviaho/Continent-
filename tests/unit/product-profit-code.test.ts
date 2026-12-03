import { describe, expect, it } from "vitest";
import { productSchema } from "@/lib/validation/product";

describe("Profit product code", () => {
  const update = productSchema.partial();
  it("keeps leading zeroes and trims pasted whitespace", () => {
    expect(update.parse({ profit_code: " 001001 " }).profit_code).toBe("001001");
  });
  it("clears on blank or null and does not clear on an unrelated update", () => {
    expect(update.parse({ profit_code: " " }).profit_code).toBeNull();
    expect(update.parse({ profit_code: null }).profit_code).toBeNull();
    expect(update.parse({ is_archived: true })).not.toHaveProperty("profit_code");
  });
  it("rejects numbers and overlong codes", () => {
    expect(update.safeParse({ profit_code: 1001 }).success).toBe(false);
    expect(update.safeParse({ profit_code: "1".repeat(101) }).success).toBe(false);
  });
});
