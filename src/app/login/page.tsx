import { redirect } from "next/navigation";
import { getT } from "@/lib/i18n/server";
import { env, isSupabaseConfigured } from "@/lib/env";
import { getSessionState } from "@/lib/auth";
import { LoginForm } from "./login-form";
import { LanguageSwitcher } from "@/components/layout/language-switcher";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!isSupabaseConfigured()) redirect("/setup");
  const { t } = await getT();
  const sp = await searchParams;
  const next = sp.next && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/";
  // Профіль доступний — одразу в застосунок. Вхід є, але профіль недоступний — показуємо причину й завершуємо сесію.
  const { status, session } = await getSessionState();
  if (status === "ok") redirect(session?.role === "market_buyer" ? "/market-procurement" : session?.role === "collection_editor" ? "/collection" : session?.role === "hr_editor" ? "/documentation" : next);
  const blocked = status === "anonymous" ? null : status;
  // Демо-кнопки та пароль — лише в демо-середовищі
  const demo = env.demoMode && env.demoPassword
    ? { password: env.demoPassword, users: [
        { role: "owner", email: "owner@demo.continent.test" },
        { role: "accountant", email: "accountant@demo.continent.test" },
        { role: "restaurant_admin", email: "chef@demo.continent.test" },
      ] }
    : null;
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-4 py-10 safe-top">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-graphite text-lg font-bold tracking-widest text-white">CC</div>
          <div className="text-sm font-bold tracking-[0.2em]">CONTINENT CONTROL</div>
          <div className="mt-1 text-sm text-muted">{t("app.tagline")}</div>
        </div>
        <div className="rounded-2xl border border-line bg-white p-6">
          <h1 className="mb-5 text-lg font-semibold">{t("auth.title")}</h1>
          <LoginForm next={next} demo={demo} blocked={blocked} />
        </div>
        <div className="mt-6 flex justify-center"><LanguageSwitcher authenticated={false} /></div>
      </div>
    </div>
  );
}
