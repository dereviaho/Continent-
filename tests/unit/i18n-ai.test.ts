import { describe, expect, it } from "vitest";
import { messages } from "@/lib/i18n/messages";
import { translate } from "@/lib/i18n/core";
import { sanitizeExtraction } from "@/lib/ai/sanitize";
import { ExtractionSchema, toStrictJsonSchema, type Extraction } from "@/lib/ai/schema";

describe("переклади", () => {
  it("усі ключі мають uk/ru/en без порожніх значень", () => {
    for (const [k, v] of Object.entries(messages)) {
      expect(v, k).toHaveLength(3);
      v.forEach((s) => expect(s.trim().length, k).toBeGreaterThan(0));
    }
  });
  it("підстановка змінних і мова за замовчуванням", () => {
    expect(translate("uk", "inv.issue.line_total_mismatch", { line: 2, expected: "10", actual: "12" })).toContain("Рядок 2");
    expect(translate("en", "nav.dashboard")).toBe("Dashboard");
    expect(translate("ru", "nav.invoices")).toBe("Накладные");
  });
});

const f = (value: string | null, confidence = 0.9) => ({ value, confidence });
const sample: Extraction = {
  document_type: "invoice", language: "uk", handwritten: false,
  supplier_legal_type: { value: null, confidence: 0 },
  supplier_iban: f(null, 0),
  recipient_legal_type: { value: null, confidence: 0 },
  recipient_name: f(null, 0),
  recipient_edrpou: f(null, 0),
  supplier_name: f("ТОВ Тест"), supplier_edrpou: f("ЄДРПОУ 1234 5678"), invoice_number: f("15"), invoice_date: f("31.12.2026"),
  subtotal: f("1 000,00"), vat_amount: f("200"), total_amount: f("1200 грн"), vat_rate: f("20"),
  prices_include_vat: { value: true, confidence: 0.9 },
  items: [{ name: f("Картопля"), quantity: f("10,5"), unit: f("Кг."), unit_price: f("20"), line_total: f("210"), vat_rate: f(null, 0), package_size: f(null, 0), package_unit: f(null, 0) }],
  doubts: [], overall_confidence: 0.9,
};

describe("нормалізація відповіді ІІ (без вигадування даних)", () => {
  it("невалідні формати стають null з нульовою впевненістю", () => {
    const x = sanitizeExtraction(sample);
    expect(x.invoice_date).toEqual({ value: null, confidence: 0 }); // не ISO — не вгадуємо
    expect(x.total_amount).toEqual({ value: null, confidence: 0 }); // "1200 грн" — не число
    expect(x.subtotal.value).toBe("1000");
    expect(x.supplier_edrpou.value).toBe("12345678");
    expect(x.items[0].quantity.value).toBe("10.5");
    expect(x.items[0].unit.value).toBe("кг");
  });
  it("JSON-схема для strict-режиму: усі поля обовʼязкові, без зайвих", () => {
    const js = toStrictJsonSchema(ExtractionSchema) as { required: string[]; additionalProperties: boolean };
    expect(js.additionalProperties).toBe(false);
    expect(js.required).toContain("items");
    expect(js.required).toContain("overall_confidence");
  });
});
