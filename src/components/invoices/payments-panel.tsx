"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
import Decimal from "decimal.js";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { useToast } from "@/components/toast";
import { api, errorText, newIdempotencyKey } from "@/lib/client-api";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/utils";

interface Payment { id: string; amount: string; paid_at: string; method: string | null; comment: string | null }

export function PaymentsPanel({ invoiceId, total, paid, payments, accountingComment, dueDate }: {
  invoiceId: string; total: string; paid: string; payments: Payment[]; accountingComment: string | null; dueDate: string | null;
}) {
  const { t, locale } = useT();
  const toast = useToast();
  const router = useRouter();
  const remaining = new Decimal(total || 0).minus(paid || 0);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState("bank");
  const [comment, setComment] = useState("");
  const [acc, setAcc] = useState(accountingComment ?? "");
  const [due, setDue] = useState(dueDate ?? "");
  const [busy, setBusy] = useState(false);
  const key = useRef(newIdempotencyKey());

  async function add() {
    setBusy(true);
    try {
      await api("/api/payments", { body: { invoice_id: invoiceId, amount, paid_at: date, method, comment, idempotency_key: key.current } });
      key.current = newIdempotencyKey();
      setAmount("");
      setComment("");
      toast(t("common.saved"));
      router.refresh();
    } catch (e) {
      toast(errorText(t, e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm(t("fin.deletePayment"))) return;
    try {
      await api(`/api/payments/${id}`, { method: "DELETE" });
      router.refresh();
    } catch (e) {
      toast(errorText(t, e), "error");
    }
  }

  async function saveMeta() {
    try {
      await api(`/api/invoices/${invoiceId}`, { method: "PATCH", body: { accounting_comment: acc, due_date: due || null } });
      toast(t("common.saved"));
      router.refresh();
    } catch (e) {
      toast(errorText(t, e), "error");
    }
  }

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div><dt className="text-xs text-muted">{t("inv.total")}</dt><dd className="font-semibold tabular">{formatMoney(total, locale)}</dd></div>
        <div><dt className="text-xs text-muted">{t("fin.paid")}</dt><dd className="font-semibold tabular text-down">{formatMoney(paid, locale)}</dd></div>
        <div><dt className="text-xs text-muted">{t("fin.remaining")}</dt><dd className={`font-semibold tabular ${remaining.gt(0) ? "text-up" : ""}`}>{formatMoney(remaining, locale)}</dd></div>
      </dl>
      {payments.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {payments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <div>
                <div className="font-medium tabular">{formatMoney(p.amount, locale)}</div>
                <div className="text-xs text-muted">{formatDate(p.paid_at, locale)}{p.method ? ` · ${t(`fin.m.${p.method}`)}` : ""}{p.comment ? ` · ${p.comment}` : ""}</div>
              </div>
              <button onClick={() => remove(p.id)} className="rounded-lg p-1.5 text-muted hover:bg-up-soft hover:text-up" aria-label={t("common.delete")}><Trash2 className="size-4" /></button>
            </li>
          ))}
        </ul>
      ) : null}
      {remaining.gt(0) ? (
        <div className="space-y-2 rounded-xl bg-canvas p-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("fin.payAmount")}>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={remaining.toFixed(2)} />
            </Field>
            <Field label={t("fin.payDate")}>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>
          <Field label={t("fin.method")}>
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {["bank", "cash", "card", "other"].map((m) => <option key={m} value={m}>{t(`fin.m.${m}`)}</option>)}
            </Select>
          </Field>
          <Input placeholder={t("common.comment")} value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setAmount(remaining.toFixed(2))}>{t("fin.payFull")}</Button>
            <Button size="sm" className="flex-1" disabled={busy || !amount} onClick={add}>{busy ? <Loader2 className="animate-spin" /> : <Plus />} {t("fin.addPayment")}</Button>
          </div>
        </div>
      ) : null}
      <div className="space-y-2 border-t border-line pt-3">
        <Field label={t("inv.dueDate")}><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <Field label={t("inv.accountingComment")}><Textarea rows={2} value={acc} onChange={(e) => setAcc(e.target.value)} /></Field>
        <Button size="sm" variant="outline" onClick={saveMeta}>{t("common.save")}</Button>
      </div>
    </div>
  );
}
