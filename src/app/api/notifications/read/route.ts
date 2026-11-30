import { z } from "zod";
import { apiRoute, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({ ids: z.array(z.string().uuid()).max(500).optional(), all: z.boolean().optional() });

export const POST = apiRoute({}, async (req, { session }) => {
  const body = await parseJson(req, schema);
  const supabase = await createClient();
  let q = supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", session.id).is("read_at", null);
  if (!body.all) q = q.in("id", body.ids ?? []);
  await q;
  return { ok: true };
});
