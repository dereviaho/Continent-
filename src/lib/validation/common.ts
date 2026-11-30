import { z } from "zod";

/** Десяткове число як рядок (кома або крапка) → нормалізований рядок з крапкою. */
export const decimalString = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).replace(/\s/g, "").replace(",", "."))
  .refine((v) => /^\d{1,12}(\.\d{1,4})?$/.test(v), { message: "invalid_number" });

export const optionalDecimal = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => (v === null || v === undefined || String(v).trim() === "" ? null : String(v).replace(/\s/g, "").replace(",", ".")))
  .refine((v) => v === null || /^\d{1,12}(\.\d{1,4})?$/.test(v), { message: "invalid_number" });

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const optionalIsoDate = z.union([isoDate, z.literal(""), z.null()]).optional().transform((v) => v || null);
export const shortText = (max = 300) => z.string().trim().max(max);
export const optionalText = (max = 1000) =>
  z.union([z.string(), z.null()]).optional().transform((v) => (v && v.trim() ? v.trim().slice(0, max) : null));
