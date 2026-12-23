import { z } from "zod";
import { normalizeUnit } from "../normalize";
import { validGrossWeight } from "../invoice-weight";
import { decimalString, isoDate, optionalDecimal, optionalIsoDate, optionalText } from "./common";

/** Ukrainian IBAN only: 29 characters and an ISO 7064 mod-97 checksum. */
export function isValidUkrainianIban(value: string): boolean {
  if (!/^UA[0-9]{27}$/.test(value)) return false;
  const check = Number(value.slice(2, 4));
  if (check < 2 || check > 98) return false;
  let remainder = 0;
  for (const digit of value.slice(4) + "3010" + value.slice(2, 4)) {
    remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export function normalizeSupplierIban(value: string): string {
  return value.replace(/\s/g, "").toUpperCase();
}

/** Never put an invalid OCR candidate into the editable payment field. */
export function recognizedSupplierIban(value: string | null | undefined): string {
  const iban = normalizeSupplierIban(value ?? "");
  return isValidUkrainianIban(iban) ? iban : "";
}

const recipientName = z.string().trim().max(300).transform((value) => value || null).nullable().optional();
const recipientEdrpou = z.string().trim().refine((value) => value === "" || /^(?:[0-9]{8}|[0-9]{10})$/.test(value),
  { message: "recipient_edrpou_invalid" }).transform((value) => value || null).nullable().optional();
const supplierIban = z.string().max(100).transform((value) => normalizeSupplierIban(value) || null)
  .refine((value) => value === null || isValidUkrainianIban(value), { message: "supplier_iban_invalid" }).nullable().optional();

const optionalDiscountPercent = optionalDecimal.refine((v) => v === null || Number(v) <= 100, { message: "invalid_number" });

// Article numbers are identifiers, not quantities or Profit catalogue codes.
export const invoiceArticleSchema = z.string().trim().max(100)
  .refine((v) => !/[\x00-\x1f\x7f]/.test(v))
  .transform((v) => v || null).nullable().optional();

export const confirmItemSchema = z.object({
  name_raw: z.string().trim().min(1).max(500),
  article_number: invoiceArticleSchema,
  product_id: z.string().uuid().nullable().optional(),
  profit_code: z.string().trim().min(1).max(100).nullable().optional(),
  line_profit_code: z.string().trim().min(1).max(100).nullable().optional(),
  remember_profit_code: z.boolean().optional(),
  new_product: z
    .object({
      name: z.string().trim().min(1).max(300),
      category_id: z.string().uuid().nullable().optional(),
      unit: z.string().trim().min(1).max(20).optional(),
    })
    .nullable()
    .optional(),
  quantity: decimalString,
  gross_weight: optionalDecimal.optional(),
  unit: z.string().trim().min(1).max(20),
  unit_price: decimalString,
  line_total: decimalString,
  discount_amount: optionalDecimal.optional(),
  discount_percent: optionalDiscountPercent.optional(),
  vat_rate: optionalDecimal,
  package_size: optionalDecimal,
  package_unit: optionalText(20),
  confidence: z.record(z.string(), z.number()).nullable().optional(),
}).refine((item) => validGrossWeight(item.gross_weight, item.quantity, normalizeUnit(item.unit)), { path: ["gross_weight"], message: "invalid_gross_weight" });

export const confirmSchema = z.object({
  version: z.number().int().positive(),
  supplier: z.object({
    id: z.string().uuid().nullable().optional(),
    name: z.string().trim().max(300).default(""),
    edrpou: optionalText(20),
  }),
  supplier_legal_type: z.enum(["fop", "tov"]).nullable().optional(),
  recipient_legal_type: z.enum(["fop", "tov"]).nullable().optional(),
  recipient_name: recipientName,
  recipient_edrpou: recipientEdrpou,
  supplier_iban: supplierIban,
  cash_purchase: z.boolean().optional(),
  invoice_number: z.string().trim().min(1).max(100),
  invoice_date: isoDate,
  subtotal: optionalDecimal,
  discount_amount: optionalDecimal.optional(),
  discount_percent: optionalDiscountPercent.optional(),
  vat_amount: optionalDecimal,
  total_amount: decimalString,
  vat_rate: optionalDecimal,
  prices_include_vat: z.boolean(),
  due_date: optionalIsoDate,
  review_comment: optionalText(1000),
  edit_reason: optionalText(500),
  items: z.array(confirmItemSchema).min(1).max(500),
});

export type ConfirmPayload = z.infer<typeof confirmSchema>;
