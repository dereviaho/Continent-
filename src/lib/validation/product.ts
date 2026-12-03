import { z } from "zod";
import { optionalDecimal, optionalText } from "./common";

export const productSchema = z.object({
  name: z.string().trim().min(1).max(300),
  category_id: z.string().uuid().nullable().optional(),
  base_unit: z.string().trim().min(1).max(20),
  package_size: optionalDecimal,
  package_unit: optionalText(20),
  attributes: optionalText(500),
  profit_code: z.string().trim().max(100).transform((v) => v || null).nullable().optional(),
  is_archived: z.boolean().optional(),
});
