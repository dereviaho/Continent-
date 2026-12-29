"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import type { Locale } from "@/lib/i18n/core";

const messages = {
  uk: { reset: "Скинути пароль", disable: "Вимкнути доступ", enable: "Увімкнути доступ", confirm: "Підтвердити", cancel: "Скасувати", close: "Готово",
    resetNote: "Попередній пароль перестане діяти. Новий пароль буде показано лише в цьому вікні.",
    disableNote: "Доступ до документації буде вимкнено. Обліковий запис і документи залишаться.",
    enableNote: "Доступ буде відновлено тільки до документації.", newPassword: "Новий пароль", copy: "Скопіювати", copied: "Скопійовано",
    personal: "Передайте пароль співробітнику особисто.", error: "Не вдалося виконати дію. Оновіть сторінку й перевірте стан доступу." },
  ru: { reset: "Сбросить пароль", disable: "Отключить доступ", enable: "Включить доступ", confirm: "Подтвердить", cancel: "Отмена", close: "Готово",
    resetNote: "Старый пароль перестанет работать. Новый пароль будет показан только в этом окне.",
    disableNote: "Доступ к документации будет закрыт. Учётная запись и документы останутся.",
    enableNote: "Доступ восстановится только к документации.", newPassword: "Новый пароль", copy: "Скопировать", copied: "Скопировано",
    personal: "Передай пароль сотруднику лично.", error: "Не удалось выполнить действие. Обнови страницу и проверь статус доступа." },
  en: { reset: "Reset password", disable: "Disable access", enable: "Enable access", confirm: "Confirm", cancel: "Cancel", close: "Done",
    resetNote: "The old password will stop working. The new one is shown only in this dialog.",
    disableNote: "Documentation access will be disabled. The account and its documents will remain.",
    enableNote: "Only Documentation access will be restored.", newPassword: "New password", copy: "Copy", copied: "Copied",
    personal: "Share the password with the employee privately.", error: "Unable to complete the action. Refresh and check the access status." },
} as const;
const marketNotes={uk:{disableNote:"Доступ до закупівель ринку буде вимкнено. Покупки залишаться.",enableNote:"Відновиться лише доступ до Л-закупівель."},ru:{disableNote:"Доступ к закупкам рынка будет закрыт. Покупки сохранятся.",enableNote:"Восстановится только доступ к Л-закупкам."},en:{disableNote:"Market purchase access will be disabled; records remain.",enableNote:"Only market purchasing access will be restored."}} as const;
const collectionNotes = {
  uk: { disableNote: "Доступ до інкасації буде вимкнено. Обліковий запис та звіти залишаться.", enableNote: "Доступ буде відновлено тільки до інкасації." },
  ru: { disableNote: "Доступ к инкассации будет закрыт. Учётная запись и отчёты останутся.", enableNote: "Доступ восстановится только к инкассации." },
  en: { disableNote: "Collection access will be disabled. The account and reports will remain.", enableNote: "Only collection access will be restored." },
} as const;
type Action = "reset" | "disable" | "enable";
const button = "rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium hover:bg-canvas disabled:opacity-50";
const primary = "rounded-lg bg-graphite px-3 py-2 text-sm font-medium text-white disabled:opacity-50";

export function HrEmployeeActions({ id, name, enabled, canReset, locale, scope="documentation" }: { id: string; name: string; enabled: boolean; canReset: boolean; locale: Locale; scope?: "documentation" | "collection" | "market" }) {
  const t = { ...(messages[locale] ?? messages.uk), ...(scope === "collection" ? collectionNotes[locale] ?? collectionNotes.uk : scope==="market"?marketNotes[locale]??marketNotes.uk:{}) };
  const router = useRouter();
  const [action, setAction] = useState<Action | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  function open(a: Action | null) {
    if (busy) return;
    setAction(a); setPassword(""); setError(false); setCopied(false);
  }
  async function apply() {
    if (!action || busy || password) return;
    setBusy(true); setError(false);
    try {
      const result = await fetch(`/api/employees/${scope}/${id}`, {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, confirmed: true }),
      });
      if (!result.ok) throw new Error();
      const data = await result.json();
      if (action === "reset") {
        if (typeof data.password !== "string" || !data.password) throw new Error();
        setPassword(data.password);
      } else {
        setAction(null); router.refresh();
      }
    } catch {
      setError(true);
    } finally { setBusy(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(password); setCopied(true); }
    catch { input.current?.select(); }
  }
  return <div className="flex flex-wrap justify-end gap-1.5">
    {canReset && <button type="button" className={button} onClick={() => open("reset")}>{t.reset}</button>}
    <button type="button" className={button} onClick={() => open(enabled ? "disable" : "enable")}>{enabled ? t.disable : t.enable}</button>
    <Dialog open={Boolean(action)} onOpenChange={(value) => { if (!value) open(null); }}>
      {action && <DialogContent title={password ? t.newPassword : t[action]} description={password ? t.personal : t[`${action}Note`]}>
        <p className="mb-3 text-sm font-medium">{name}</p>
        {password ? <>
          <div className="mb-3 flex flex-wrap gap-2">
            <input ref={input} aria-label={t.newPassword} className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2 font-mono text-sm"
              value={password} readOnly autoComplete="off" spellCheck={false} />
            <button type="button" className={button} onClick={copy}>{copied ? t.copied : t.copy}</button>
          </div>
          <button type="button" className={primary} onClick={() => { open(null); router.refresh(); }}>{t.close}</button>
        </> : <>
          {error && <p role="alert" className="mb-3 text-sm text-red-700">{t.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} className={primary} onClick={apply}>{t.confirm}</button>
            <button type="button" disabled={busy} className={button} onClick={() => open(null)}>{t.cancel}</button>
          </div>
        </>}
      </DialogContent>}
    </Dialog>
  </div>;
}
