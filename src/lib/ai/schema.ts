import { z } from "zod";

/** Поле з оцінкою впевненості. Числа передаються рядками ("150.00"), щоб уникнути float. */
const Field = z.object({
  value: z.string().nullable().describe("Exact value from the document, or null if absent/unreadable. Never guess."),
  confidence: z.number().describe("0..1 — how sure you are the value is read correctly"),
});

const LegalType = z.object({
  value: z.enum(["fop", "tov"]).nullable().describe("fop for ФОП, tov for ТОВ, otherwise null"),
  confidence: z.number(),
});

const Item = z.object({
  name: Field.describe("Product name exactly as written in the document"),
  article_number: Field.describe("Printed supplier item code, article or SKU exactly as written, preserve leading zeroes. Null if absent. Not a guessed Profit code.").optional(),
  profit_code: Field.describe("Product code explicitly labeled Profit on the document; null if not explicitly labeled Profit. Never infer from a generic article, barcode or name.").optional(),
  quantity: Field.describe("Decimal number with dot, e.g. '12.5'"),
  unit: Field.describe("Unit as written: кг, г, л, мл, шт, уп, ящ ..."),
  unit_price: Field.describe("Price per unit, decimal with dot"),
  line_total: Field.describe("Line total amount, decimal with dot"),
  discount_amount: Field.describe("Explicit monetary discount, positive full amount, never inferred").optional(),
  discount_percent: Field.describe("Explicit discount percent, 0–100, never inferred").optional(),
  vat_rate: Field.describe("VAT rate percent for the line if shown, e.g. '20'"),
  package_size: Field.describe("Amount in ONE billed bottle, bag or package, e.g. '0.75' for one 0.75 L bottle. Use only a clearly printed size, not the case configuration or the line total."),
  package_unit: Field.describe("Printed measurement for package_size: kg, g, L, or mL. Null when it is not printed or readable."),
});

export const ExtractionSchema = z.object({
  document_type: z.enum(["invoice", "not_invoice", "unreadable"]),
  language: z.enum(["uk", "ru", "en", "mixed", "unknown"]),
  handwritten: z.boolean(),
  supplier_name: Field,
  supplier_legal_type: LegalType,
  supplier_iban: Field,
  recipient_legal_type: LegalType,
  recipient_name: Field,
  recipient_edrpou: Field,
  supplier_edrpou: Field.describe("ЄДРПОУ / ІПН code of the supplier, digits only (8 or 10 digits)"),
  invoice_number: Field,
  invoice_date: Field.describe("Date in ISO format YYYY-MM-DD"),
  subtotal: Field.describe("Sum without VAT"),
  discount_amount: Field.describe("Explicit monetary discount, positive full amount, never inferred").optional(),
  discount_percent: Field.describe("Explicit discount percent, 0–100, never inferred").optional(),
  vat_amount: Field.describe("VAT amount"),
  total_amount: Field.describe("Grand total of the invoice"),
  vat_rate: Field.describe("Invoice VAT rate percent, e.g. '20', '7', '0'"),
  prices_include_vat: z.object({ value: z.boolean().nullable(), confidence: z.number() }),
  items: z.array(Item),
  doubts: z.array(z.string()).describe("Short notes about unreadable or doubtful places"),
  overall_confidence: z.number(),
});

export type Extraction = z.infer<typeof ExtractionSchema>;
export type ExtractionField = z.infer<typeof Field>;
export type ExtractionItem = z.infer<typeof Item>;

export const MatchSchema = z.object({
  matches: z.array(
    z.object({
      line: z.number().describe("1-based line number from the input"),
      product_id: z.string().nullable().describe("Catalog product id if IDENTICAL, otherwise null"),
      confidence: z.number(),
      reason: z.string(),
    }),
  ),
});
export type MatchResult = z.infer<typeof MatchSchema>;

/** JSON Schema для провайдерів зі strict-режимом (усі поля required, additionalProperties=false). */
export function toStrictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (n.type === "object" && n.properties && typeof n.properties === "object") {
      n.additionalProperties = false;
      n.required = Object.keys(n.properties as object);
    }
    delete n.$schema;
    for (const v of Object.values(n)) {
      if (Array.isArray(v)) v.forEach(walk);
      else walk(v);
    }
  };
  walk(json);
  return json;
}
