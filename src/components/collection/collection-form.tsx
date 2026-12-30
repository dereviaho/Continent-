"use client";
import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { api, errorText } from "@/lib/client-api";
import { collectionRowsFor, collectionBlockHeading, isExtraExpense, type ExpenseComments, collectionCell, collectionSchema, collectionAmountsWithTotals, collectionAmountsForDisplay, isCalculatedCollectionRow, CANTEEN_EXPENSE_KEYS, MAX_BANQUET_PREPAYMENTS, BANQUET_KINDS, BANQUET_LABELS, banquetKind, type BanquetPrepayment, type CollectionReport } from "@/lib/cash-collection";
import { cn } from "@/lib/utils";
import { CollectionPhotos } from "./collection-photos";

export function CollectionForm({ canEdit, organizationId, restaurantId, restaurantName, reportDate, report }: { canEdit: boolean; organizationId: string; restaurantId: string; restaurantName: string; reportDate: string; report: CollectionReport | null }) {
  const { t } = useT(); const router = useRouter();
  const [amounts, setAmounts] = useState(report?.amounts ?? {});
  const note = report?.note ?? "";
  const [expenseComments,setExpenseComments]=useState<ExpenseComments>(report?.expense_comments??{});
  const [banquets, setBanquets] = useState<BanquetPrepayment[]>(report?.banquet_prepayments ?? []);
  const calculated = collectionAmountsForDisplay(amounts, restaurantName,banquets,reportDate);
  const [version, setVersion] = useState(report?.version ?? null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const change = (key:string,value:string) => {setAmounts(old=>({...old,[key]:value}));setDirty(true);setMessage("");setError(false);};
  const changeBanquet = (i: number, key: keyof BanquetPrepayment, value: string) => {
    setBanquets(old=>old.map((entry,index)=>index===i?{...entry,[key]:value}:entry));setDirty(true);setMessage("");setError(false);
  };
  async function save(e: React.FormEvent) {
    e.preventDefault(); if(!canEdit)return; setMessage(""); setError(false);
    const payload=collectionSchema.safeParse({restaurantId, reportDate, version, amounts:Object.fromEntries(Object.entries(collectionAmountsWithTotals(amounts, restaurantName,banquets,reportDate)).filter(([,v])=>v.trim()!=="")),note,expenseComments:Object.fromEntries(Object.entries(expenseComments).filter(([,v])=>v.trim())),banquetPrepayments:banquets.filter(b=>b.amount.trim()||b.banquetDate||b.note.trim())});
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
        <tbody>{collectionRowsFor([restaurantName]).map(row=>{
          const kind="kind" in row?row.kind:null;
          const heading=collectionBlockHeading(row.key,[restaurantName]);

          return <Fragment key={row.key}>
          {heading&&<tr className="bg-slate-200"><th colSpan={2} className="px-3 py-2 text-left font-semibold">{heading}</th></tr>}
          {row.key==="channel_subtotal"&&<>
            {([...BANQUET_KINDS,"legacy"] as const).map(category=>{
              const group=banquets.map((entry,index)=>({entry,index})).filter(({entry})=>banquetKind(entry,reportDate)===category);
              if(category==="legacy"&&!group.length)return null;
              const lines=group.length?group:[{entry:{kind:category==="legacy"?undefined:category,amount:"",banquetDate:"",note:""},index:-1}];
              return <Fragment key={category}>{lines.map(({entry,index},number)=>{
                const label=BANQUET_LABELS[category]+(lines.length>1?" "+(number+1):"");
                const update=(key:"amount"|"banquetDate"|"note",value:string)=>{
                  if(index>=0){changeBanquet(index,key,value);return;}
                  setBanquets(old=>[...old,{...entry,[key]:value}]);setDirty(true);setMessage("");setError(false);
                };
                const disabled=busy||!canEdit||(index<0&&banquets.length>=MAX_BANQUET_PREPAYMENTS);
                return <Fragment key={number}>
                  <tr className="border-t border-line"><th scope="row" className="px-3 py-2 text-left font-medium">{label}</th><td className="border-l border-line p-1.5"><Input aria-label={label} inputMode="decimal" value={entry.amount} disabled={disabled} onChange={e=>update("amount",e.target.value)} className="text-right" placeholder="—" /></td></tr>
                  <tr><td colSpan={2} className="border-b border-line p-3 space-y-2">
                    <label className="block text-xs">{t("collection.banquetDate")}<Input type="date" value={entry.banquetDate} disabled={disabled} onChange={e=>update("banquetDate",e.target.value)} className="mt-1" /></label>
                    <label className="block text-xs">{t("collection.banquetNote")}<Textarea value={entry.note} maxLength={500} disabled={disabled} onChange={e=>update("note",e.target.value)} className="mt-1" /></label>
                    {canEdit&&index>=0&&<Button type="button" variant="ghost" size="sm" disabled={busy} onClick={()=>{setBanquets(old=>old.filter((_,i)=>i!==index));setDirty(true);setMessage("");}}>{t("common.delete")}</Button>}
                  </td></tr>
                </Fragment>;
              })}
              {canEdit&&category!=="legacy"&&group.length>0&&<tr><td colSpan={2} className="border-b border-line p-2"><Button type="button" variant="outline" disabled={busy||banquets.length>=MAX_BANQUET_PREPAYMENTS} onClick={()=>setBanquets(old=>[...old,{kind:category,amount:"",banquetDate:"",note:""}])}>+ {BANQUET_LABELS[category]}</Button></td></tr>}
              </Fragment>;
            })}
          </>}
          {row.key===CANTEEN_EXPENSE_KEYS[0]&&<tr className="bg-slate-100"><th colSpan={2} className="px-3 py-2 text-left font-semibold">Расходы</th></tr>}
          {row.key!=="channel_subtotal"&&<tr className={cn(kind==="subtotal"&&"bg-slate-100",kind==="total"&&"border-t-2 font-semibold")}>
            <th scope="row" className="break-words border-b border-r border-line px-3 py-1.5 text-left font-medium" aria-label={collectionCell(row)}>{isExtraExpense(row.key)?<Input aria-label={row.label+" · Коментар"} placeholder="Коментар" value={expenseComments[row.key]??""} maxLength={500} disabled={busy||!canEdit} onChange={e=>{setExpenseComments(old=>({...old,[row.key]:e.target.value}));setDirty(true);setMessage("");setError(false);}} />:row.label}</th>
            <td className="border-b border-line p-1.5"><Input aria-label={collectionCell(row)} inputMode="decimal" value={calculated[row.key]??""} onChange={e=>change(row.key,e.target.value)} readOnly={isCalculatedCollectionRow(row.key,restaurantName)} disabled={busy||!canEdit} className={cn("h-9 text-right tabular",isCalculatedCollectionRow(row.key,restaurantName)&&"bg-slate-100 font-semibold")} placeholder="—" /></td>
          </tr>}</Fragment>;
        })}</tbody>
      </table>
    </div>
    <CollectionPhotos canUpload={canEdit} organizationId={organizationId} restaurantId={restaurantId} reportDate={reportDate} saved={version!==null} />
    {canEdit&&<div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white p-3 lg:bottom-3">
      <Button type="submit" disabled={busy||(!dirty&&version!==null)}>{busy? t("collection.saving"):t("common.save")}</Button>
      {message?<span role={error?"alert":"status"} className={error?"text-sm text-up":"text-sm text-down"}>{message}</span>:null}
      {!message&&dirty?<span className="text-xs text-muted">{t("collection.unsaved")}</span>:null}
    </div>}
  </form>;
}
