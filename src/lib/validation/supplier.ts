import { z } from "zod";
import { optionalText } from "./common";

export const supplierSchema = z.object({
  name: z.string().trim().min(1).max(300),
  edrpou: optionalText(20).transform((v) => (v ? v.replace(/\D/g, "") : null))
    .refine((v) => v === null || /^\d{8,10}$/.test(v), { message: "edrpou_invalid" }),
  contact_person: optionalText(200),
  phone: optionalText(50),
  email: optionalText(200).refine((v) => v === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), { message: "email_invalid" }),
  address: optionalText(500),
  iban: optionalText(40).transform((v) => (v ? v.replace(/\s/g, "").toUpperCase() : null))
    .refine((v) => v === null || /^[A-Z]{2}[0-9A-Z]{13,32}$/.test(v), { message: "iban_invalid" }),
  bank_name: optionalText(200),
  notes: optionalText(2000),
  is_archived: z.boolean().optional(),
});
