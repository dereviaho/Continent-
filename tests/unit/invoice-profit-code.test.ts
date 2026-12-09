import { expect, it } from "vitest";
import { invoiceLineProfitCode, profitAliasKey } from "@/lib/invoice-profit-code";
import { matchProfit, searchProfit } from "@/lib/profit-match";

it("uses the saved invoice code ahead of the product card, including an intentionally empty code", () => {
  const products = { profit_code: "001" };
  expect(invoiceLineProfitCode({ products })).toBe("001");
  expect(invoiceLineProfitCode({ products, profit_code_set: true, profit_code: "002" })).toBe("002");
  expect(invoiceLineProfitCode({ products, profit_code_set: true, profit_code: null })).toBeNull();
});
it("normalizes equivalent packaging but keeps sizes, units and product names separate", () => {
  const ref = profitAliasKey("Оливки «Зелені»", "пляшка", "750", "мл");
  expect(ref).toBe(profitAliasKey("оливки зелені", "пл", "0,75", "л"));
  expect(ref).not.toBe(profitAliasKey("оливки зелені", "пл", "0,5", "л"));
  expect(ref).not.toBe(profitAliasKey("оливки зелені", "пл", "0,75", "кг"));
  expect(ref).not.toBe(profitAliasKey("оливки чорні", "пл", "0,75", "л"));
  expect(ref).not.toBe(profitAliasKey("оливки зелені", "кг", "0,75", "л"));
});
it("finds exact product synonyms without guessing between generic olive variants", () => {
  const entries = [
    {code:"001",name:"Оливки зелені з кісточкою"},
    {code:"002",name:"Оливки чорні без кісточки"},
    {code:"003",name:"Свинина ошийок"},
  ];
  expect(matchProfit("Шия свинна",entries).auto?.code).toBe("003");
  expect(matchProfit("Оливки",entries)).toMatchObject({auto:null,choices:expect.arrayContaining(entries.slice(0,2))});
  expect(searchProfit("маслины чорні",entries)).toEqual([entries[1]]);
});
