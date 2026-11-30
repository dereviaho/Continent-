"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Menu, Plus, WifiOff, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";
import { NAV_ICONS } from "./icons";
import type { NavKey } from "@/lib/permissions";
import { LanguageSwitcher } from "./language-switcher";

interface NavItem { key: NavKey; href: string; mobile: boolean }

export function AppShell({ nav, user, unread, isDemo, canUpload, children }: {
  nav: NavItem[];
  user: { name: string; role: string; org: string };
  unread: number;
  isDemo: boolean;
  canUpload: boolean;
  children: React.ReactNode;
}) {
  const { t } = useT();
  const pathname = usePathname();
  const router = useRouter();
  const [moreOpen, setMoreOpen] = useState(false);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const on = () => setOffline(!navigator.onLine);
    on();
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);
  useEffect(() => setMoreOpen(false), [pathname]);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  }

  const mobileMain = nav.filter((n) => n.mobile).slice(0, 4);
  const mobileMore = nav.filter((n) => !mobileMain.includes(n));

  const badge = (key: NavKey) =>
    key === "notifications" && unread > 0 ? (
      <span className="ml-auto rounded-full bg-up px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">{unread > 99 ? "99+" : unread}</span>
    ) : null;

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Бокове меню — комп'ютер */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-white lg:flex">
        <div className="px-6 pb-4 pt-6">
          <div className="text-[13px] font-bold tracking-[0.18em]">CONTINENT CONTROL</div>
          <div className="mt-1 truncate text-xs text-muted">{user.org}</div>
          {isDemo ? <div className="mt-2 inline-block rounded-md bg-doubt px-2 py-0.5 text-[11px] font-medium text-yellow-800">{t("common.demoBadge")}</div> : null}
        </div>
        {canUpload ? (
          <div className="px-4 pb-3">
            <Link href="/invoices/upload" className="flex h-10 items-center justify-center gap-2 rounded-xl bg-graphite text-sm font-medium text-white hover:bg-graphite-soft">
              <Plus className="size-4" /> {t("staff.upload")}
            </Link>
          </div>
        ) : null}
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {nav.map((n) => {
            const Icon = NAV_ICONS[n.key];
            return (
              <Link key={n.key} href={n.href}
                className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition", isActive(n.href) ? "bg-canvas font-medium text-graphite" : "text-muted hover:bg-canvas hover:text-graphite")}>
                <Icon className="size-[18px]" />
                {t(`nav.${n.key}`)}
                {badge(n.key)}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-line p-4">
          <div className="truncate text-sm font-medium">{user.name}</div>
          <div className="truncate text-xs text-muted">{t(`role.${user.role}`)}</div>
          <div className="mt-3 flex items-center justify-between">
            <LanguageSwitcher />
            <button onClick={logout} className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-muted hover:bg-canvas hover:text-graphite">
              <LogOut className="size-3.5" /> {t("common.logout")}
            </button>
          </div>
        </div>
      </aside>

      {/* Верхня панель — телефон */}
      <header className="sticky top-0 z-20 border-b border-line bg-white/90 backdrop-blur safe-top lg:hidden">
        <div className="flex h-12 items-center justify-between px-4">
          <div className="text-[12px] font-bold tracking-[0.16em]">CONTINENT CONTROL</div>
          {isDemo ? <span className="rounded-md bg-doubt px-2 py-0.5 text-[10px] font-medium text-yellow-800">DEMO</span> : null}
        </div>
      </header>

      {offline ? (
        <div className="flex items-center justify-center gap-2 bg-up px-4 py-1.5 text-xs text-white">
          <WifiOff className="size-3.5" /> {t("common.offline")}
        </div>
      ) : null}
      {isDemo ? <div className="hidden bg-doubt px-6 py-1.5 text-center text-xs text-yellow-900 lg:block">{t("common.demoBanner")}</div> : null}

      <main className="mx-auto max-w-[1400px] px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8">{children}</main>

      {/* Нижня навігація — телефон */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur safe-bottom lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {mobileMain.slice(0, 2).map((n) => <MobileTab key={n.key} item={n} active={isActive(n.href)} label={t(`nav.${n.key}`)} badge={badge(n.key)} />)}
          {canUpload ? (
            <Link href="/invoices/upload" className="flex flex-col items-center justify-center py-1.5" aria-label={t("staff.upload")}>
              <span className="flex size-11 items-center justify-center rounded-2xl bg-graphite text-white shadow-md"><Plus className="size-6" /></span>
            </Link>
          ) : <span />}
          {mobileMain.slice(2, 3).map((n) => <MobileTab key={n.key} item={n} active={isActive(n.href)} label={t(`nav.${n.key}`)} badge={badge(n.key)} />)}
          <button onClick={() => setMoreOpen(true)} className="flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] text-muted">
            <Menu className="size-5" />
            {t("common.more")}
          </button>
        </div>
      </nav>

      {moreOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-graphite/40" onClick={() => setMoreOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-white p-4 safe-bottom">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-sm font-medium">{user.name}</div>
                <div className="text-xs text-muted">{t(`role.${user.role}`)} · {user.org}</div>
              </div>
              <button onClick={() => setMoreOpen(false)} className="rounded-lg p-1 text-muted" aria-label={t("common.close")}><X className="size-5" /></button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[...mobileMain.slice(3), ...mobileMore].map((n) => {
                const Icon = NAV_ICONS[n.key];
                return (
                  <Link key={n.key} href={n.href} className={cn("flex flex-col items-center gap-1.5 rounded-xl border border-line px-2 py-3 text-xs", isActive(n.href) && "bg-canvas")}>
                    <Icon className="size-5" />
                    <span className="text-center">{t(`nav.${n.key}`)}</span>
                  </Link>
                );
              })}
            </div>
            <div className="mt-4 flex items-center justify-between">
              <LanguageSwitcher />
              <button onClick={logout} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted hover:bg-canvas">
                <LogOut className="size-4" /> {t("common.logout")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MobileTab({ item, active, label, badge }: { item: NavItem; active: boolean; label: string; badge: React.ReactNode }) {
  const Icon = NAV_ICONS[item.key];
  return (
    <Link href={item.href} className={cn("relative flex flex-col items-center justify-center gap-0.5 py-2 text-[11px]", active ? "text-graphite" : "text-muted")}>
      <Icon className="size-5" />
      <span className="max-w-full truncate px-1">{label}</span>
      {badge ? <span className="absolute right-3 top-1">{badge}</span> : null}
    </Link>
  );
}
