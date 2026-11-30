"use client";
import { useRouter } from "next/navigation";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";

export function MarkAllRead() {
  const { t } = useT();
  const router = useRouter();
  return (
    <Button variant="outline" onClick={async () => {
      await fetch("/api/notifications/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ all: true }) });
      router.refresh();
    }}><CheckCheck /> {t("notif.markAll")}</Button>
  );
}

export function NotificationLink({ id, href, unread, children }: { id: string; href: string | null; unread: boolean; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <button className="block w-full text-left" onClick={async () => {
      if (unread) await fetch("/api/notifications/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [id] }) });
      if (href) router.push(href);
      else router.refresh();
    }}>{children}</button>
  );
}
