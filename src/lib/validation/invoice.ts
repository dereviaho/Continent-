import { z } from "zod";
import { decimalString, isoDate, optionalDecimal, optionalIsoDate, optionalText } from "./common";

export const confirmItemSchema = z.object({
  name_raw: z.string().trim().min(1).max(500),
  product_id: z.string().uuid().nullable().optional(),
  profit_code: z.string().trim().min(1).max(100).nullable().optional(),
  new_product: z
    .object({
      name: z.string().trim().min(1).max(300),
      category_id: z.string().uuid().nullable().optional(),
      unit: z.string().trim().min(1).max(20).optional(),
    })
    .nullable()
    .optional(),
  quantity: decimalString,
  unit: z.string().trim().min(1).max(20),
  unit_price: decimalString,
  line_total: decimalString,
  vat_rate: optionalDecimal,
  package_size: optionalDecimal,
  package_unit: optionalText(20),
  confidence: z.record(z.string(), z.number()).nullable().optional(),
});

export const confirmSchema = z.object({
  version: z.number().int().positive(),
  supplier: z.object({
    id: z.string().uuid().nullable().optional(),
    name: z.string().trim().max(300).default(""),
    edrpou: optionalText(20),
  }),
  invoice_number: z.string().trim().min(1).max(100),
  invoice_date: isoDate,
  subtotal: optionalDecimal,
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
