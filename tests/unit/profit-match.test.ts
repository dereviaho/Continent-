import { describe, expect, it } from "vitest";
import { createProfitMatcher, matchProfit } from "@/lib/profit-match";

const entries = [
  { code: "142206", name: "Абсент Вінсент" },
  { code: "000721", name: "Вершки 20%" },
  { code: "000733", name: "Вершки 33%" },
  { code: "880072", name: "Соус солодкий Чилі Сонячна Долина" },
  { code: "880058", name: "Соус солодкий Чілі Ранкова Зірка" },
  { code: "880045", name: "Піно Гріджіо Срібний Берег 0,375" },
  { code: "880007", name: "Піно Гріджіо Срібний Берег 0,75" },
];

describe("Profit catalogue matching before invoice confirmation", () => {
  it("fills the code for a unique normalized exact or reordered full name", () => {
    const match = createProfitMatcher(entries);
    expect(match("АБСЕНТ Вінсент, (лтр)", false).auto?.code).toBe("142206");
    expect(match("солодкий Соус Чилі Сонячна Долина").auto?.code).toBe("880072");
    expect(match("Вершки 20 %").auto?.code).toBe("000721");
  });
  it("handles an isolated OCR typo with sufficient confidence", () => {
    expect(matchProfit("Абсент Вінснт", entries).auto?.code).toBe("142206");
    expect(createProfitMatcher(entries)("Абсент Вінснт", false).auto).toBeNull();
  });
  it("does not guess between identical names or competing typos", () => {
    expect(matchProfit("Абсент Вінсент", [...entries, { code: "2", name: "Абсент Вінсент" }])).toMatchObject({ auto: null, choices: expect.any(Array) });
    expect(matchProfit("Абсент Вінснт", [...entries, { code: "3", name: "Абсент Вінсонт" }]).auto).toBeNull();
  });
  it("keeps an abbreviated product with two possible brands for manual review", () => {
    const result = matchProfit("соус Солодкий Чилі", entries);
    expect(result.auto).toBeNull();
    expect(result.choices.map((c) => c.code)).toEqual(expect.arrayContaining(["880072", "880058"]));
  });
  it("keeps concentrations and package variants separate", () => {
    expect(matchProfit("Вершки 25%", entries).choices).toEqual([]);
    expect(matchProfit("Піно Гріджіо Срібний Берег 0.75", entries).auto?.code).toBe("880007");
    expect(matchProfit("Піно Гріджіо Срібний Берег", entries).auto).toBeNull();
    expect(matchProfit("Піно Гріджіо Срібний Берег 0 75", entries).auto).toBeNull();
  });
});
