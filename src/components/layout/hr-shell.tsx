"use client";
import Link from "next/link";
import { useState } from "react";
import { useT } from "@/lib/i18n/client";

export function HrShell({ children,collection=false,collectionOnly=false,banquetUnread=0 }: { children: React.ReactNode;collection?:boolean;collectionOnly?:boolean;banquetUnread?:number }) {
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
    {collection&&<nav className="flex flex-wrap gap-3 border-b border-line bg-white px-4 py-2 text-sm">{!collectionOnly&&<Link href="/documentation">{t("nav.documentation")}</Link>}<Link href="/collection">{t("nav.collection")}</Link>{banquetUnread>0&&<Link href="/collection#banquet-notices" className="font-semibold text-amber-800">Банкети ({banquetUnread})</Link>}</nav>}
    <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
  </div>;
}
