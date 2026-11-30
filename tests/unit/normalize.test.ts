import { describe, expect, it } from "vitest";
import { normalizeEdrpou, normalizeText, normalizeUnit } from "@/lib/normalize";
import { similarity } from "@/lib/similarity";

describe("нормалізація", () => {
  it("текст: регістр, лапки, апостроф, ё", () => {
    expect(normalizeText("  Картопля  СВІЖА, «Ґала» 1кг 'Ёлка' М’ясо")).toBe("картопля свіжа ґала 1кг елка мясо");
  });
  it("ЄДРПОУ: лише 8 або 10 цифр", () => {
    expect(normalizeEdrpou("ЄДРПОУ 12345678")).toBe("12345678");
    expect(normalizeEdrpou("1234567890")).toBe("1234567890");
    expect(normalizeEdrpou("1234")).toBeNull();
  });
  it("одиниці виміру", () => {
    expect(normalizeUnit("Кг.")).toBe("кг");
    expect(normalizeUnit("kg")).toBe("кг");
    expect(normalizeUnit("шт.")).toBe("шт");
    expect(normalizeUnit("литр")).toBe("л");
    expect(normalizeUnit("")).toBe("шт");
  });
  it("схожість назв для пропозицій обʼєднання", () => {
    expect(similarity("Картопля свіжа", "Картопля")).toBeGreaterThan(0.4);
    expect(similarity("Картопля", "Лосось")).toBeLessThan(0.2);
  });
});
