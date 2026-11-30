import { apiRoute, ApiError } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendTelegramMessage } from "@/lib/telegram";
import { isTelegramConfigured } from "@/lib/env";

export const POST = apiRoute({ rateLimit: { limit: 5, windowSec: 300, key: "tg-test" } }, async (_req, { session }) => {
  if (!isTelegramConfigured()) throw new ApiError(503, "telegram_not_configured");
  const { data } = await createAdminClient().from("users").select("telegram_chat_id").eq("id", session.id).single();
  if (!data?.telegram_chat_id) throw new ApiError(422, "telegram_not_linked");
  await sendTelegramMessage(data.telegram_chat_id, "<b>CONTINENT CONTROL</b>\n\n✅ Тестове повідомлення. Сповіщення працюють.");
  return { ok: true };
});
