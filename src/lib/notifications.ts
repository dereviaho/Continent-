import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isTelegramConfigured } from "@/lib/env";
import { makeT, isLocale } from "@/lib/i18n/core";
import { escapeHtml, sendTelegramMessage } from "@/lib/telegram";
import { formatMoney, formatPct, formatSignedMoney } from "@/lib/money";

export type NotificationType = "price_increase" | "duplicate_invoice" | "recognition_error" | "amount_mismatch" | "system";

export interface NotificationLine {
  key: string; // ключ перекладу підпису
  value: string;
}

interface NotifyInput {
  organizationId: string;
  type: NotificationType;
  eventKey: string; // унікальний ключ події — повторні сповіщення не надсилаються
  lines: (locale: "uk" | "ru" | "en") => NotificationLine[];
  data?: Record<string, unknown>;
  url?: string;
}

/**
 * Створює сповіщення для отримувачів (керівник/бухгалтер з увімкненою підпискою)
 * і надсилає в Telegram лише нові (unique user_id+event_key).
 */
export async function notify(input: NotifyInput) {
  const admin = createAdminClient();
  const { data: recipients, error } = await admin
    .from("users")
    .select("id, locale, telegram_chat_id, notify_prefs, user_roles!inner(role)")
    .eq("organization_id", input.organizationId)
    .eq("is_active", true)
    .in("user_roles.role", ["owner", "accountant"]);
  if (error) {
    console.error("[notify] recipients", error.message);
    return;
  }
  const targets = (recipients ?? []).filter((u) => {
    const prefs = (u.notify_prefs ?? {}) as Record<string, boolean>;
    return prefs[input.type] !== false;
  });
  if (targets.length === 0) return;

  const rows = targets.map((u) => {
    const locale = isLocale(u.locale) ? u.locale : "uk";
    const t = makeT(locale);
    const lines = input.lines(locale);
    return {
      organization_id: input.organizationId,
      user_id: u.id,
      type: input.type,
      title: t(`notif.${input.type}`),
      body: lines.map((l) => `${t(l.key)}: ${l.value}`).join("\n"),
      data: { ...(input.data ?? {}), url: input.url ?? null },
      event_key: input.eventKey,
      telegram_status: "pending",
    };
  });

  const { data: inserted, error: insErr } = await admin
    .from("notifications")
    .upsert(rows, { onConflict: "user_id,event_key", ignoreDuplicates: true })
    .select("id, user_id, title, body");
  if (insErr) {
    console.error("[notify] insert", insErr.message);
    return;
  }

  for (const n of inserted ?? []) {
    const u = targets.find((x) => x.id === n.user_id);
    const prefs = (u?.notify_prefs ?? {}) as Record<string, boolean>;
    if (!isTelegramConfigured() || !u?.telegram_chat_id || prefs.telegram === false) {
      await admin.from("notifications").update({ telegram_status: "skipped" }).eq("id", n.id);
      continue;
    }
    const html = `<b>CONTINENT CONTROL</b>\n\n<b>${escapeHtml(n.title)}</b>\n\n${escapeHtml(n.body)}`;
    try {
      await sendTelegramMessage(u.telegram_chat_id, html);
      await admin.from("notifications").update({ telegram_status: "sent", telegram_sent_at: new Date().toISOString() }).eq("id", n.id);
    } catch (e) {
      console.error("[notify] telegram", (e as Error).message);
      await admin.from("notifications").update({ telegram_status: "failed" }).eq("id", n.id);
    }
  }
}

function fmtDate(d: string | null | undefined) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}.${m}.${y}`;
}

/** Сповіщення про підвищення цін по підтвердженій накладній. */
export async function notifyPriceIncreases(invoiceId: string) {
  const admin = createAdminClient();
  const { data: alerts } = await admin
    .from("price_alerts")
    .select("id, organization_id, product_id, supplier_id, invoice_id, previous_price, new_price, diff, diff_pct, unit, invoice_date, direction, notified_at, products(name), suppliers(name), restaurants(name)")
    .eq("invoice_id", invoiceId)
    .eq("direction", "increase")
    .is("notified_at", null);
  if (!alerts?.length) return;

  const orgId = alerts[0].organization_id;
  const { data: setting } = await admin.from("settings").select("value").eq("organization_id", orgId).eq("key", "price_alert_min_pct").maybeSingle();
  const minPct = Number(setting?.value ?? 0) || 0;

  for (const a of alerts) {
    const product = (a.products as unknown as { name: string } | null)?.name ?? "—";
    const supplier = (a.suppliers as unknown as { name: string } | null)?.name ?? "—";
    const restaurant = (a.restaurants as unknown as { name: string } | null)?.name ?? "—";
    if (Number(a.diff_pct) >= minPct) {
      await notify({
        organizationId: orgId,
        type: "price_increase",
        // одна подія = товар + постачальник + накладна + нова ціна
        eventKey: `price:${a.product_id}:${a.supplier_id}:${a.invoice_id}:${a.new_price}`,
        url: `/invoices/${a.invoice_id}`,
        data: { invoice_id: a.invoice_id, product_id: a.product_id },
        lines: (l) => [
          { key: "inv.restaurant", value: restaurant },
          { key: "inv.supplier", value: supplier },
          { key: "inv.product", value: product },
          { key: "inv.prevPrice", value: `${formatMoney(a.previous_price, l)}/${a.unit}` },
          { key: "inv.newPrice", value: `${formatMoney(a.new_price, l)}/${a.unit}` },
          { key: "inv.diff", value: `${formatSignedMoney(a.diff, l)} (${formatPct(a.diff_pct, l)})` },
          { key: "common.date", value: fmtDate(a.invoice_date) },
        ],
      });
    }
    await admin.from("price_alerts").update({ notified_at: new Date().toISOString() }).eq("id", a.id);
  }
}

export async function notifyInvoiceEvent(
  type: "duplicate_invoice" | "recognition_error" | "amount_mismatch",
  invoiceId: string,
  extra?: { message?: string },
) {
  const admin = createAdminClient();
  const { data: inv } = await admin
    .from("invoices")
    .select("id, organization_id, invoice_number, invoice_date, total_amount, supplier_name_raw, restaurants(name), suppliers(name)")
    .eq("id", invoiceId)
    .maybeSingle();
  if (!inv) return;
  const restaurant = (inv.restaurants as unknown as { name: string } | null)?.name ?? "—";
  const supplier = (inv.suppliers as unknown as { name: string } | null)?.name ?? inv.supplier_name_raw ?? "—";
  await notify({
    organizationId: inv.organization_id,
    type,
    eventKey: `${type}:${invoiceId}`,
    url: `/invoices/${invoiceId}`,
    data: { invoice_id: invoiceId },
    lines: (l) => {
      const t = makeT(l);
      const out: NotificationLine[] = [
        { key: "inv.restaurant", value: restaurant },
        { key: "inv.supplier", value: supplier },
        { key: "inv.number", value: inv.invoice_number ?? "—" },
        { key: "common.date", value: fmtDate(inv.invoice_date) },
      ];
      if (inv.total_amount) out.push({ key: "inv.total", value: formatMoney(inv.total_amount, l) });
      if (extra?.message) out.push({ key: "common.comment", value: extra.message.startsWith("ai.") ? t(extra.message) : extra.message });
      return out;
    },
  });
}
