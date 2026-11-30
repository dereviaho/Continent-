"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send, Unlink, Link2, Webhook } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { useToast } from "@/components/toast";
import { api, errorText } from "@/lib/client-api";
import { LanguageSwitcher } from "@/components/layout/language-switcher";

export function ProfileForm({ fullName, prefs, showAlerts }: { fullName: string; prefs: Record<string, boolean>; showAlerts: boolean }) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [name, setName] = useState(fullName);
  const [p, setP] = useState(prefs);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <Field label={t("emp.fullName")}><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label={t("common.language")}><LanguageSwitcher /></Field>
      {showAlerts ? (
        <Field label={t("set.notifications")}>
          <div className="space-y-1.5">
            {["price_increase", "duplicate_invoice", "recognition_error", "amount_mismatch", "telegram"].map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={p[k] !== false} onChange={(e) => setP({ ...p, [k]: e.target.checked })} />
                {k === "telegram" ? "Telegram" : t(`notif.${k}`)}
              </label>
            ))}
          </div>
        </Field>
      ) : null}
      <Button disabled={busy} onClick={async () => {
        setBusy(true);
        try { await api("/api/profile", { method: "PATCH", body: { full_name: name, notify_prefs: p } }); toast(t("common.saved")); router.refresh(); }
        catch (e) { toast(errorText(t, e), "error"); } finally { setBusy(false); }
      }}>{busy ? <Loader2 className="animate-spin" /> : null}{t("common.save")}</Button>
    </div>
  );
}

export function TelegramConnect({ configured, connected, isOwner }: { configured: boolean; connected: boolean; isOwner: boolean }) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!configured) return <p className="rounded-lg bg-doubt p-3 text-sm text-yellow-900">{t("set.telegramNotConfigured")}</p>;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast(errorText(t, e), "error"); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">{connected ? `✓ ${t("set.telegramConnected")}` : t("set.telegramHint")}</p>
      <div className="flex flex-wrap gap-2">
        {!connected ? (
          <Button disabled={busy} onClick={() => run(async () => {
            const res = await api<{ url: string }>("/api/telegram/link", { body: {} });
            window.open(res.url, "_blank", "noopener");
          })}><Link2 /> {t("set.telegramConnect")}</Button>
        ) : (
          <>
            <Button variant="outline" disabled={busy} onClick={() => run(async () => { await api("/api/telegram/test", { body: {} }); toast(t("common.saved")); })}><Send /> {t("set.telegramTest")}</Button>
            <Button variant="ghost" disabled={busy} onClick={() => run(async () => { await api("/api/telegram/link", { method: "DELETE" }); router.refresh(); })}><Unlink /> {t("set.telegramDisconnect")}</Button>
          </>
        )}
        {isOwner ? <Button variant="ghost" disabled={busy} onClick={() => run(async () => { await api("/api/telegram/setup-webhook", { body: {} }); toast(t("common.saved")); })}><Webhook /> {t("set.telegramWebhook")}</Button> : null}
        <Button variant="ghost" onClick={() => router.refresh()}>↻</Button>
      </div>
    </div>
  );
}

export function OrgSettingsForm({ orgName, minPct, tolerance }: { orgName: string; minPct: number; tolerance: number }) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      setBusy(true);
      try {
        await api("/api/settings", { method: "PATCH", body: {
          organization_name: String(fd.get("org")),
          price_alert_min_pct: Number(String(fd.get("pct")).replace(",", ".")) || 0,
          math_tolerance: Number(String(fd.get("tol")).replace(",", ".")) || 0,
        } });
        toast(t("common.saved"));
        router.refresh();
      } catch (err) { toast(errorText(t, err), "error"); } finally { setBusy(false); }
    }}>
      <Field label={t("set.organization")}><Input name="org" defaultValue={orgName} required /></Field>
      <Field label={t("set.priceThreshold")} hint={t("set.priceThresholdHint")}><Input name="pct" inputMode="decimal" defaultValue={String(minPct)} /></Field>
      <Field label={t("set.mathTolerance")}><Input name="tol" inputMode="decimal" defaultValue={String(tolerance)} /></Field>
      <Button disabled={busy}>{t("common.save")}</Button>
    </form>
  );
}
