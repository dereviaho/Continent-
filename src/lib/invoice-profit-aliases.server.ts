import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { InvoiceProfitAlias } from "./invoice-profit-code";

export async function readInvoiceProfitAliases(db: SupabaseClient, organizationId: string, restaurantId: string, supplierId: string) {
  const rows: InvoiceProfitAlias[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db.from("invoice_profit_aliases").select("normalized_name,unit,pack_key,profit_code")
      .eq("organization_id", organizationId).eq("restaurant_id", restaurantId).eq("supplier_id", supplierId)
      .order("normalized_name").order("unit").order("pack_key").range(offset, offset + 499);
    if (error) return { rows: [], error };
    rows.push(...data);
    if (data.length < 500) return { rows, error: null };
  }
}
