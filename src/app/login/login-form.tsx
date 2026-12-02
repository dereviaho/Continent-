"use client";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";

export function LoginForm({ next, demo, blocked }: {
  next: string;
  demo: { password: string; users: { role: string; email: string }[] } | null;
  blocked: "no_access" | "inactive" | "no_role" | null;
}) {
  const { t } = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Сесія є, але профіль недоступний: завершуємо її, щоб користувач міг увійти знову після виправлення
  useEffect(() => {
    if (blocked) fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  }, [blocked]);

  async function signIn(e?: string, p?: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: e ?? email, password: p ?? password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error === "rate_limited" ? t("auth.rateLimited") : json.error === "inactive" ? t("auth.inactive")
          : json.error === "not_configured" ? t(json.details === "no_role" ? "auth.noRole" : "auth.noAccess") : t("auth.invalid"));
        return;
      }
      window.location.assign(next);
    } catch {
      setError(t("err.network"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      {blocked ? (
        <p className="mb-4 rounded-lg bg-up-soft px-3 py-2 text-sm text-up" role="alert">
          {t(blocked === "inactive" ? "auth.inactive" : blocked === "no_role" ? "auth.noRole" : "auth.noAccess")}
        </p>
      ) : null}
      <form onSubmit={(ev) => { ev.preventDefault(); signIn(); }} className="space-y-4">
        <Field label={t("auth.email")}>
          <Input type="email" autoComplete="username" inputMode="email" required value={email} onChange={(ev) => setEmail(ev.target.value)} />
        </Field>
        <Field label={t("auth.password")}>
          <Input type="password" autoComplete="current-password" required value={password} onChange={(ev) => setPassword(ev.target.value)} />
        </Field>
        {error ? <p className="rounded-lg bg-up-soft px-3 py-2 text-sm text-up" role="alert">{error}</p> : null}
        <Button type="submit" className="w-full" size="lg" disabled={loading}>
          {loading ? <Loader2 className="animate-spin" /> : null}
          {t("auth.signIn")}
        </Button>
      </form>
      {demo ? (
        <div className="mt-6 border-t border-line pt-5">
          <div className="text-sm font-medium">{t("auth.demoTitle")}</div>
          <div className="mb-3 text-xs text-muted">{t("auth.demoHint")}</div>
          <div className="space-y-2">
            {demo.users.map((u) => (
              <Button key={u.role} variant="outline" className="w-full justify-between" disabled={loading} onClick={() => signIn(u.email, demo.password)}>
                <span>{t(`role.${u.role}`)}</span>
                <span className="text-xs text-muted">{u.email}</span>
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
