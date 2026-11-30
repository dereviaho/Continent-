"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { useToast } from "@/components/toast";
import { api, errorText, ClientApiError } from "@/lib/client-api";

type Rest = { id: string; name: string };
const PREFS = ["price_increase", "duplicate_invoice", "recognition_error", "amount_mismatch", "telegram"] as const;

export interface EmployeeData {
  id?: string; email?: string; full_name: string; position: string | null; role: string; restaurant_ids: string[];
  is_active?: boolean; notify_prefs?: Record<string, boolean>; telegram_chat_id?: string | null;
}

function TempPassword({ value }: { value: string }) {
  const { t } = useT();
  return (
    <div className="rounded-xl border border-doubt-line bg-doubt p-4">
      <div className="text-xs font-medium text-yellow-900">{t("emp.tempPassword")}</div>
      <div className="mt-1 select-all font-mono text-lg">{value}</div>
      <p className="mt-2 text-xs text-yellow-900">{t("emp.tempPasswordHint")}</p>
    </div>
  );
}

export function EmployeeDialog({ restaurants, initial, selfId }: { restaurants: Rest[]; initial?: EmployeeData; selfId: string }) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const editing = Boolean(initial?.id);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState<string | null>(null);
  const [role, setRole] = useState(initial?.role ?? "restaurant_admin");
  const [rids, setRids] = useState<string[]>(initial?.restaurant_ids ?? []);
  const [prefs, setPrefs] = useState<Record<string, boolean>>(initial?.notify_prefs ?? {});

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (role === "restaurant_admin" && rids.length === 0) return toast(t("emp.needRestaurant"), "error");
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        full_name: fd.get("full_name"), position: fd.get("position") || null, role,
        restaurant_ids: role === "restaurant_admin" ? rids : [],
      };
      if (editing) {
        body.notify_prefs = prefs;
        const chat = String(fd.get("telegram_chat_id") ?? "").trim();
        body.telegram_chat_id = chat || null;
        await api(`/api/employees/${initial!.id}`, { method: "PATCH", body });
        toast(t("common.saved"));
        setOpen(false);
      } else {
        body.email = fd.get("email");
        const res = await api<{ temp_password: string }>("/api/employees", { body });
        setPw(res.temp_password);
      }
      router.refresh();
    } catch (err) {
      if (err instanceof ClientApiError && err.code === "email_exists") toast(t("emp.emailExists"), "error");
      else if (err instanceof ClientApiError && err.code === "self_lock") toast(t("emp.selfLock"), "error");
      else toast(errorText(t, err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setPw(null); }}>
      <DialogTrigger asChild>
        {editing ? <Button size="sm" variant="ghost"><Pencil /></Button> : <Button><Plus /> {t("emp.add")}</Button>}
      </DialogTrigger>
      <DialogContent title={editing ? initial!.full_name : t("emp.add")}>
        {pw ? (
          <div className="space-y-4"><TempPassword value={pw} /><DialogClose asChild><Button className="w-full">{t("common.close")}</Button></DialogClose></div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            {!editing ? <Field label={`${t("auth.email")} *`}><Input name="email" type="email" required /></Field> : <div className="text-sm text-muted">{initial?.email}</div>}
            <Field label={`${t("emp.fullName")} *`}><Input name="full_name" required defaultValue={initial?.full_name} /></Field>
            <Field label={t("emp.position")}><Input name="position" defaultValue={initial?.position ?? ""} /></Field>
            <Field label={t("emp.role")}>
              <Select value={role} onChange={(e) => setRole(e.target.value)} disabled={initial?.id === selfId}>
                {["owner", "accountant", "restaurant_admin"].map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
              </Select>
            </Field>
            {role === "restaurant_admin" ? (
              <Field label={t("emp.restaurants")}>
                <div className="grid grid-cols-2 gap-1.5">
                  {restaurants.map((r) => (
                    <label key={r.id} className="flex items-center gap-2 rounded-lg border border-line px-2 py-1.5 text-sm">
                      <input type="checkbox" checked={rids.includes(r.id)} onChange={(e) => setRids(e.target.checked ? [...rids, r.id] : rids.filter((x) => x !== r.id))} /> {r.name}
                    </label>
                  ))}
                </div>
              </Field>
            ) : null}
            {editing ? (
              <>
                <Field label={t("emp.notifyRecipients")}>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {PREFS.map((p) => (
                      <label key={p} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={prefs[p] !== false} onChange={(e) => setPrefs({ ...prefs, [p]: e.target.checked })} />
                        {p === "telegram" ? "Telegram" : t(`notif.${p}`)}
                      </label>
                    ))}
                  </div>
                </Field>
                <Field label="Telegram chat ID" hint={t("set.telegramHint")}><Input name="telegram_chat_id" inputMode="numeric" defaultValue={initial?.telegram_chat_id ?? ""} /></Field>
              </>
            ) : null}
            <div className="flex justify-end gap-2 pt-2">
              <DialogClose asChild><Button type="button" variant="ghost">{t("common.cancel")}</Button></DialogClose>
              <Button disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null}{t("common.save")}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function EmployeeActions({ id, active, isSelf }: { id: string; active: boolean; isSelf: boolean }) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [pw, setPw] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center justify-end gap-1">
      {!isSelf ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={async () => {
          setBusy(true);
          try { await api(`/api/employees/${id}`, { method: "PATCH", body: { is_active: !active } }); router.refresh(); } catch (e) { toast(errorText(t, e), "error"); } finally { setBusy(false); }
        }}>{active ? t("emp.deactivate") : t("emp.activate")}</Button>
      ) : null}
      <Dialog open={Boolean(pw)} onOpenChange={(o) => !o && setPw(null)}>
        <Button size="sm" variant="ghost" disabled={busy} title={t("emp.resetPassword")} onClick={async () => {
          if (!confirm(`${t("emp.resetPassword")}?`)) return;
          try { setPw((await api<{ temp_password: string }>(`/api/employees/${id}/reset-password`, { body: {} })).temp_password); } catch (e) { toast(errorText(t, e), "error"); }
        }}><KeyRound /></Button>
        <DialogContent title={t("emp.resetPassword")}>{pw ? <TempPassword value={pw} /> : null}</DialogContent>
      </Dialog>
    </div>
  );
}
