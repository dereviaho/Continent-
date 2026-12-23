"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { api, errorText } from "@/lib/client-api";
import { COLLECTION_ROWS, collectionCell, collectionSchema, type CollectionReport } from "@/lib/cash-collection";
import { cn } from "@/lib/utils";

export function CollectionForm({ restaurantId, restaurantName, reportDate, report }: { restaurantId: string; restaurantName: string; reportDate: string; report: CollectionReport | null }) {
  const { t } = useT(); const router = useRouter();
  const [amounts, setAmounts] = useState(report?.amounts ?? {});
  const [note, setNote] = useState(report?.note ?? "");
  const [version, setVersion] = useState(report?.version ?? null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const change = (key:string,value:string) => {setAmounts(old=>({...old,[key]:value}));setDirty(true);setMessage("");setError(false);};
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMessage(""); setError(false);
    const payload=collectionSchema.safeParse({restaurantId, reportDate, version, amounts:Object.fromEntries(Object.entries(amounts).filter(([,v])=>v.trim()!=="")),note});
    if(!payload.success){setError(true);setMessage(t("collection.invalid"));return;}
    setBusy(true);
    try{
      const result=await api<{version:number;updated_at:string}>("/api/collection",{body:payload.data});
      setVersion(result.version);setDirty(false);setMessage(t("common.saved"));router.refresh();
    }catch(e){setError(true);setMessage(errorText(t,e));}
    finally{setBusy(false);}
  }
  return <form onSubmit={save} className="space-y-4">
    <div className="overflow-hidden rounded-xl border border-line bg-white">
      <table className="w-full table-fixed border-collapse text-sm">
        <thead><tr className="bg-canvas"><th className="w-[52%] border-b border-r border-line p-3 text-left">{t("collection.row")}</th><th className="border-b border-line p-3 text-right">{restaurantName}</th></tr></thead>
        <tbody>{COLLECTION_ROWS.map(row=>{
          const kind="kind" in row?row.kind:null;
          if(kind==="heading")return <tr key={row.key}><th colSpan={2} className="border-b border-t border-line bg-yellow-200 px-3 py-2 text-left font-semibold">{row.label}</th></tr>;
          return <tr key={row.key} className={cn(kind==="subtotal"&&"bg-slate-100",kind==="total"&&"border-t-2 font-semibold")}>
            <th scope="row" className="break-words border-b border-r border-line px-3 py-1.5 text-left font-medium" aria-label={collectionCell(row)}>{row.label}</th>
            <td className="border-b border-line p-1.5"><Input aria-label={collectionCell(row)} inputMode="decimal" value={amounts[row.key]??""} onChange={e=>change(row.key,e.target.value)} disabled={busy} className="h-9 text-right tabular" placeholder="—" /></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <label className="block text-sm font-medium">{t("collection.note")}<Textarea value={note} maxLength={1000} disabled={busy} onChange={e=>{setNote(e.target.value);setDirty(true);setMessage("");}} className="mt-1" /></label>
    <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white p-3 lg:bottom-3">
      <Button type="submit" disabled={busy||(!dirty&&version!==null)}>{busy? t("collection.saving"):t("common.save")}</Button>
      {message?<span role={error?"alert":"status"} className={error?"text-sm text-up":"text-sm text-down"}>{message}</span>:null}
      {!message&&dirty?<span className="text-xs text-muted">{t("collection.unsaved")}</span>:null}
    </div>
  </form>;
}
