"use client";
import { useState } from "react";
import { useT } from "@/lib/i18n/client";

export function HrShell({ children }: { children: React.ReactNode }) {
  const { t } = useT();
  const [busy,setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    const result = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    if (result?.ok) window.location.replace("/login");
    else setBusy(false);
  }
  return <div className="min-h-dvh">
    <header className="border-b border-line bg-white px-4 py-3">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
        <span className="text-xs font-bold tracking-widest">CONTINENT CONTROL</span>
        <button type="button" disabled={busy} onClick={logout} className="rounded-xl border border-line px-3 py-2 text-sm">{t("common.logout")}</button>
      </div>
    </header>
    <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
  </div>;
}
