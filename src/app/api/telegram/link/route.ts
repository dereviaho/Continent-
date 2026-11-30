import { apiRoute, ApiError } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { getBotUsername } from "@/lib/telegram";
import { isTelegramConfigured } from "@/lib/env";

/** Генерує одноразовий код привʼязки й посилання на бота. */
export const POST = apiRoute({ rateLimit: { limit: 10, windowSec: 600, key: "tg-link" } }, async (_req, { session }) => {
  if (!isTelegramConfigured()) throw new ApiError(503, "telegram_not_configured");
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const code = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  await createAdminClient().from("users").update({ telegram_link_code: code }).eq("id", session.id);
  const username = await getBotUsername();
  if (!username) throw new ApiError(503, "telegram_unavailable");
  return { url: `https://t.me/${username}?start=${code}` };
});

export const DELETE = apiRoute({}, async (_req, { session }) => {
  await createAdminClient().from("users").update({ telegram_chat_id: null, telegram_link_code: null }).eq("id", session.id);
  return { ok: true };
});
