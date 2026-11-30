import { env, isAiConfigured, isSupabaseConfigured, isTelegramConfigured } from "@/lib/env";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const checks = [
    { label: "Supabase (NEXT_PUBLIC_SUPABASE_URL / ANON_KEY)", ok: isSupabaseConfigured() },
    { label: "SUPABASE_SERVICE_ROLE_KEY", ok: Boolean(env.serviceRoleKey) },
    { label: "SETUP_TOKEN", ok: Boolean(env.setupToken) },
    { label: `AI (${env.aiProvider})`, ok: isAiConfigured() },
    { label: "Telegram (TELEGRAM_BOT_TOKEN)", ok: isTelegramConfigured() },
  ];
  return (
    <div className="min-h-dvh bg-canvas px-4 py-10">
      <div className="mx-auto max-w-lg space-y-5">
        <div>
          <div className="text-sm font-bold tracking-[0.2em]">CONTINENT CONTROL</div>
          <h1 className="mt-2 text-2xl font-semibold">Первинне налаштування</h1>
          <p className="mt-1 text-sm text-muted">Створення організації та облікового запису керівника. Доступно лише один раз і лише з SETUP_TOKEN.</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-5">
          <div className="mb-3 text-sm font-medium">Стан сервера</div>
          <ul className="space-y-1.5 text-sm">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center justify-between gap-3">
                <span>{c.label}</span>
                <span className={c.ok ? "text-down" : "text-up"}>{c.ok ? "налаштовано" : "немає"}</span>
              </li>
            ))}
          </ul>
        </div>
        {isSupabaseConfigured() && env.serviceRoleKey && env.setupToken ? (
          <SetupForm demoMode={env.demoMode} />
        ) : (
          <p className="rounded-xl bg-doubt p-4 text-sm text-yellow-900">Додайте змінні середовища (див. README → «Публікація») і перезапустіть застосунок.</p>
        )}
      </div>
    </div>
  );
}
