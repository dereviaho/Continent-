"use client";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const LANGS = [
  { code: "uk", label: "УКР" },
  { code: "ru", label: "РУС" },
  { code: "en", label: "ENG" },
] as const;

export function LanguageSwitcher({ authenticated = true }: { authenticated?: boolean }) {
  const { locale } = useT();
  const router = useRouter();
  async function change(code: string) {
    await fetch(authenticated ? "/api/profile" : "/api/locale", {
      method: authenticated ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale: code }),
    }).catch(() => {});
    router.refresh();
  }
  return (
    <div className="flex rounded-lg bg-canvas p-0.5" role="group" aria-label="Language">
      {LANGS.map((l) => (
        <button key={l.code} onClick={() => change(l.code)}
          className={cn("rounded-md px-2 py-1 text-[11px] font-medium", locale === l.code ? "bg-white shadow-sm" : "text-muted")}>
          {l.label}
        </button>
      ))}
    </div>
  );
}
