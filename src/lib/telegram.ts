import "server-only";
import { env } from "@/lib/env";

// Адреса можна перевизначити для тестів (TELEGRAM_API_URL)
const api = () => process.env.TELEGRAM_API_URL ?? "https://api.telegram.org";

export function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function call<T>(method: string, body: Record<string, unknown>): Promise<T> {
  if (!env.telegramToken) throw new Error("telegram_not_configured");
  const res = await fetch(`${api()}/bot${env.telegramToken}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => null)) as { ok: boolean; result?: T; description?: string } | null;
  if (!json?.ok) throw new Error(`telegram_error: ${json?.description ?? res.status}`);
  return json.result as T;
}

export function sendTelegramMessage(chatId: string, html: string) {
  return call("sendMessage", { chat_id: chatId, text: html, parse_mode: "HTML", disable_web_page_preview: true });
}

let botUsername: string | null = null;
export async function getBotUsername(): Promise<string | null> {
  if (!env.telegramToken) return null;
  if (botUsername) return botUsername;
  try {
    const me = await call<{ username: string }>("getMe", {});
    botUsername = me.username;
    return botUsername;
  } catch {
    return null;
  }
}

export function setTelegramWebhook(url: string) {
  return call("setWebhook", {
    url,
    secret_token: env.telegramWebhookSecret,
    allowed_updates: ["message"],
    drop_pending_updates: true,
  });
}
