import { z } from "zod";
import { NextResponse } from "next/server";
import { apiRoute, dbError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { LOCALE_COOKIE } from "@/lib/i18n/server";

const schema = z.object({
  full_name: z.string().trim().min(1).max(200).optional(),
  locale: z.enum(["uk", "ru", "en"]).optional(),
  notify_prefs: z.record(z.enum(["price_increase", "duplicate_invoice", "recognition_error", "amount_mismatch", "telegram"]), z.boolean()).optional(),
});

export const PATCH = apiRoute({}, async (req) => {
  const body = await parseJson(req, schema);
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_my_profile", {
    p_full_name: body.full_name ?? null,
    p_locale: body.locale ?? null,
    p_notify_prefs: body.notify_prefs ?? null,
  });
  if (error) dbError(error);
  const res = NextResponse.json({ ok: true });
  if (body.locale) res.cookies.set(LOCALE_COOKIE, body.locale, { path: "/", maxAge: 31536000, sameSite: "lax" });
  return res;
});
