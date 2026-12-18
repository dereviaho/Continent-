import { z } from "zod";
import { validInvoiceExportDay } from "@/lib/invoice-export-date";

export const transferUnits = ["кг", "л", "шт"] as const;
const numeric = (scale: number) => z.string().max(32)
  .transform((value) => value.trim().replace(",", "."))
  .refine((value) => new RegExp(`^\\d{1,9}(\\.\\d{1,${scale}})?$`).test(value));
export const transferInput = z.strictObject({
  request_id: z.uuid(),
  source_restaurant_id: z.uuid(),
  destination_restaurant_id: z.uuid(),
  transfer_date: z.string().refine(validInvoiceExportDay),
  transfer_number: z.string().trim().max(100).optional().default(""),
  note: z.string().trim().max(500).optional().default(""),
  items: z.array(z.strictObject({
    name: z.string().trim().min(1).max(250),
    unit: z.enum(transferUnits),
    quantity: numeric(4).refine((value) => Number(value) > 0),
    unit_price: numeric(4).nullish(),
    discount_amount: numeric(2).nullish(),
    profit_code: z.string().trim().max(40).nullish(),
  }).refine((row) => row.unit !== "шт" || Number.isInteger(Number(row.quantity)))).min(1).max(100),
}).refine((body) => body.source_restaurant_id !== body.destination_restaurant_id);
export const receiveTransferInput = z.strictObject({ id: z.uuid(), actual_quantities: z.array(numeric(4)).min(1).max(100) });
export const transferMonth = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
export function monthAfter(month: string) {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 10);
}
