import { z } from "zod";
import { apiRoute, ApiError, dbError, parseJson, uuid } from "@/lib/api";
import { readInvoiceProfitAliases } from "@/lib/invoice-profit-aliases.server";
import { createClient } from "@/lib/supabase/server";

const schema = z.strictObject({
  item_id: uuid,
  code: z.string().trim().min(1).max(100),
  version: z.number().int().positive(),
});

export const PATCH = apiRoute<{ id: string }>({ capability: "confirmInvoices", rateLimit: { limit: 120, windowSec: 300, key: "invoice-profit-code" } }, async (req, { params }) => {
  const id = uuid.parse(params.id);
  const { item_id, code, version } = await parseJson(req, schema);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_invoice_line_profit_code", {
    p_invoice_id: id, p_item_id: item_id, p_code: code, p_expected_version: version,
  });
  if (error) dbError(error);
  return data;
});


export const GET = apiRoute<{ id: string }>({ capability: "confirmInvoices", rateLimit: { limit: 120, windowSec: 300, key: "invoice-profit-aliases" } }, async (req, { params, session }) => {
  const id = uuid.parse(params.id);
  const supplier = uuid.parse(new URL(req.url).searchParams.get("supplier"));
  const supabase = await createClient();
  const { data: invoice, error } = await supabase.from("invoices").select("restaurant_id")
    .eq("id", id).eq("organization_id", session.organizationId).maybeSingle();
  if (error) dbError(error);
  if (!invoice) throw new ApiError(404, "invoice_not_found");
  const aliases = await readInvoiceProfitAliases(supabase, session.organizationId, invoice.restaurant_id, supplier);
  if (aliases.error) dbError(aliases.error);
  return { aliases: aliases.rows };
});
