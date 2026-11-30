import { apiRoute, ApiError } from "@/lib/api";
import { env, isTelegramConfigured } from "@/lib/env";
import { setTelegramWebhook } from "@/lib/telegram";

/** Реєстрація webhook бота (керівник). Потрібні APP_URL і TELEGRAM_WEBHOOK_SECRET. */
export const POST = apiRoute({ capability: "manageSettings" }, async (req) => {
  if (!isTelegramConfigured() || !env.telegramWebhookSecret) throw new ApiError(503, "telegram_not_configured");
  const base = env.appUrl ?? new URL(req.url).origin;
  if (!base.startsWith("https://")) throw new ApiError(422, "https_required");
  await setTelegramWebhook(`${base.replace(/\/$/, "")}/api/telegram/webhook`);
  return { ok: true };
});
