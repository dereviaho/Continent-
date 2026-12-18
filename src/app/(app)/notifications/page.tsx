import { Bell, Copy, FileWarning, TrendingUp, Calculator, Send } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/common";
import { MarkAllRead, NotificationLink } from "@/components/forms/notifications-client";
import { cn, formatDateTime } from "@/lib/utils";

const ICONS = { price_increase: TrendingUp, duplicate_invoice: Copy, recognition_error: FileWarning, amount_mismatch: Calculator, system: Bell } as const;

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ unread?: string }> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const { t, locale } = await getT();
  const supabase = await createClient();
  let q = supabase.from("notifications").select("id, type, title, body, data, read_at, created_at, telegram_status").eq("user_id", session.id).order("created_at", { ascending: false }).limit(200);
  if (sp.unread === "1") q = q.is("read_at", null);
  const { data } = await q;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("notif.title")} actions={<MarkAllRead />} />
      <Card className="overflow-hidden">
        {!data?.length ? <EmptyState text={t("notif.empty")} /> : (
          <ul className="divide-y divide-line">
            {data.map((n) => {
              const Icon = ICONS[n.type as keyof typeof ICONS] ?? Bell;
              const unread = !n.read_at;
              const stockTransfer = (n.data as { kind?: string } | null)?.kind === "stock_transfer";
              return (
                <li key={n.id} className={cn(unread && "bg-canvas/70")}>
                  <NotificationLink id={n.id} href={(n.data as { url?: string } | null)?.url ?? null} unread={unread}>
                    <div className="flex gap-3 px-4 py-4 sm:px-5">
                      <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl", n.type === "price_increase" ? "bg-up-soft text-up" : n.type === "system" ? "bg-canvas" : "bg-doubt text-yellow-800")}>
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className={cn("text-sm", unread ? "font-semibold" : "font-medium")}>{t(stockTransfer ? "notif.stockTransfer" : `notif.${n.type}`)}</div>
                          <div className="shrink-0 text-xs text-muted">{formatDateTime(n.created_at, locale)}</div>
                        </div>
                        <pre className="mt-1 whitespace-pre-wrap font-sans text-sm text-muted">{n.body}</pre>
                        {n.telegram_status === "sent" ? <div className="mt-1 flex items-center gap-1 text-[11px] text-muted"><Send className="size-3" /> {t("notif.tgSent")}</div> : null}
                      </div>
                      {unread ? <span className="mt-2 size-2 shrink-0 rounded-full bg-up" /> : null}
                    </div>
                  </NotificationLink>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
