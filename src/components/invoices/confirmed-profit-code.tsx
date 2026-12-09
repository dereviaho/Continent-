"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorText } from "@/lib/client-api";
import { useT } from "@/lib/i18n/client";
import { matchProfit, searchProfit, type ProfitEntry } from "@/lib/profit-match";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/toast";

export function ConfirmedProfitCode({ invoiceId, itemId, version, name, code, catalogue }: {
  invoiceId: string; itemId: string; version: number; name: string; code: string | null; catalogue: readonly ProfitEntry[];
}) {
  const { t } = useT();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ProfitEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const choices = !open ? [] : query.trim() ? searchProfit(query, catalogue, 12) : matchProfit(name, catalogue).choices;

  async function save() {
    if (!selected || busy) return;
    setIssue("");
    setBusy(true);
    try {
      await api(`/api/invoices/${invoiceId}/profit-code`, {
        method: "PATCH", body: { item_id: itemId, code: selected.code, version },
      });
      setOpen(false);
      toast(t("inv.profitSaved"));
      router.refresh();
    } catch (e) { setIssue(errorText(t, e)); }
    finally { setBusy(false); }
  }

  return <div className="mt-1 min-w-28 space-y-1">
    <div className="text-xs text-muted break-all">{t("prod.profitCode")}: {code ?? "—"}</div>
    <button type="button" aria-expanded={open} className="text-xs underline" onClick={() => {
      setOpen(!open); setQuery(""); setSelected(null); setIssue("");
    }}>{open ? t("common.cancel") : t("inv.profitEdit")}</button>
    {open && <div className="w-[min(66vw,19rem)] space-y-1 rounded-lg border border-line bg-white p-2">
      <Input type="search" aria-label={t("prod.profitSearch")} placeholder={t("prod.profitSearch")} value={query}
        onChange={(e) => { setQuery(e.target.value); setSelected(null); }} />
      {choices.map((x) => <button key={x.code} type="button" aria-pressed={selected?.code === x.code}
        className="block w-full rounded p-1 text-left text-xs aria-pressed:bg-canvas hover:bg-canvas"
        onClick={() => setSelected(x)}>{x.code} · {x.name}</button>)}
      {issue && <p role="alert" className="text-xs text-up">{issue}</p>}
      <Button type="button" size="sm" onClick={save} disabled={busy || !selected}>{t("common.save")}</Button>
    </div>}
  </div>;
}
