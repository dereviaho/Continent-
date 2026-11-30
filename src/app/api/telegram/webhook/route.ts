import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendTelegramMessage } from "@/lib/telegram";

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Webhook Telegram: привʼязка чату за кодом /start <code>. Перевіряється секретний заголовок. */
export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!env.telegramToken || !env.telegramWebhookSecret || !safeEqual(secret, env.telegramWebhookSecret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const update = (await req.json().catch(() => null)) as { message?: { chat?: { id: number }; text?: string } } | null;
  const chatId = update?.message?.chat?.id;
  const text = update?.message?.text ?? "";
  if (!chatId) return NextResponse.json({ ok: true });
  const m = /^\/start\s+([a-f0-9]{24})$/.exec(text.trim());
  if (m) {
    const admin = createAdminClient();
    const { data: user } = await admin.from("users").select("id, full_name").eq("telegram_link_code", m[1]).maybeSingle();
    if (user) {
      await admin.from("users").update({ telegram_chat_id: String(chatId), telegram_link_code: null }).eq("id", user.id);
      await sendTelegramMessage(String(chatId), `<b>CONTINENT CONTROL</b>\n\n✅ Telegram підключено. Ви отримуватимете сповіщення.`).catch(() => {});
    } else {
      await sendTelegramMessage(String(chatId), "Код недійсний або застарів. Згенеруйте новий у застосунку.").catch(() => {});
    }
  } else if (text.startsWith("/start")) {
    await sendTelegramMessage(String(chatId), "CONTINENT CONTROL: підключіть бота з розділу «Налаштування» у застосунку.").catch(() => {});
  }
  return NextResponse.json({ ok: true });
}
