import { z } from "zod";
import { apiRoute, dbError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({
  price_alert_min_pct: z.number().min(0).max(1000).optional(),
  math_tolerance: z.number().min(0).max(100).optional(),
  default_vat_rate: z.number().min(0).max(100).optional(),
  organization_name: z.string().trim().min(1).max(200).optional(),
});

export const PATCH = apiRoute({ capability: "manageSettings" }, async (req, { session }) => {
  const body = await parseJson(req, schema);
  const supabase = await createClient();
  const { organization_name, ...rest } = body;
  const rows = Object.entries(rest).map(([key, value]) => ({
    organization_id: session.organizationId, key, value, updated_by: session.id, updated_at: new Date().toISOString(),
  }));
  if (rows.length) {
    const { error } = await supabase.from("settings").upsert(rows);
    if (error) dbError(error);
  }
  if (organization_name) {
    const { error } = await supabase.from("organizations").update({ name: organization_name }).eq("id", session.organizationId);
    if (error) dbError(error);
  }
  return { ok: true };
});
