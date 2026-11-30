import { z } from "zod";
import { optionalText } from "./common";

export const restaurantSchema = z.object({
  name: z.string().trim().min(1).max(200),
  address: optionalText(500),
  sort_order: z.number().int().min(0).max(10000).optional(),
  is_archived: z.boolean().optional(),
});
