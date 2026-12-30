"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
import {ACCOUNTING_ROWS,accountingCollectionTotal,accountingReportSchema,type AccountingReport} from "@/lib/cash-collection";
import {useT} from "@/lib/i18n/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {api,errorText} from "@/lib/client-api";

export function AccountingCollectionForm({report,reportDate,canEdit}:{report:AccountingReport|null;reportDate:string;canEdit:boolean}){
 const {t}=useT(),router=useRouter();
 const [amounts,setAmounts]=useState(report?.amounts??{});
 const [comments,setComments]=useState(report?.comments??{});
 const [version,setVersion]=useState(report?.version??null);
 const [busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(false);
 const total=accountingCollectionTotal(amounts);
 async function save(e:React.FormEvent){
  e.preventDefault();if(!canEdit)return;setMessage("");setError(false);
  const payload=accountingReportSchema.safeParse({reportDate,version,amounts:Object.fromEntries(Object.entries(amounts).filter(([,v])=>v.trim())),comments:Object.fromEntries(Object.entries(comments).filter(([,v])=>v.trim()))});
  if(!payload.success){setMessage(t("collection.invalid"));setError(true);return;}
  setBusy(true);
  try{const result=await api<{version:number}>("/api/collection/accounting",{body:payload.data});setVersion(result.version);setDirty(false);setMessage(t("common.saved"));router.refresh();}
  catch(e){setError(true);setMessage(errorText(t,e));}finally{setBusy(false);}
 }
 return <form onSubmit={save} className="space-y-3">
  <div className="overflow-hidden rounded-xl border border-line bg-white">
   <table className="w-full table-fixed text-sm"><thead><tr className="bg-canvas"><th className="w-10 p-2">№</th><th className="p-2 text-left">Куди внесені кошти</th><th className="w-[34%] p-2 text-right">Сума</th></tr></thead>
    <tbody>{ACCOUNTING_ROWS.map((row,i)=><tr key={row.key} className="border-t border-line"><th scope="row" className="p-2">{i+1}</th><td className="p-1.5"><Input aria-label={"Куди внесені кошти "+(i+1)} placeholder="—" maxLength={500} disabled={busy||!canEdit} value={comments[row.key]??""} onChange={e=>{setComments(old=>({...old,[row.key]:e.target.value}));setDirty(true);setMessage("");}}/></td><td className="p-1.5"><Input aria-label={"Сума "+(i+1)} inputMode="decimal" placeholder="—" disabled={busy||!canEdit} value={amounts[row.key]??""} onChange={e=>{setAmounts(old=>({...old,[row.key]:e.target.value}));setDirty(true);setMessage("");}} className="text-right"/></td></tr>)}
    <tr className="border-t-2 bg-slate-100 font-semibold"><th colSpan={2} className="p-3 text-left">Всього бухгалтерія</th><td className="p-3 text-right">{total??"—"}</td></tr></tbody>
   </table>
  </div>
  {canEdit&&<div className="sticky bottom-20 z-10 flex flex-wrap gap-3 rounded-xl border border-line bg-white p-3 lg:bottom-3"><Button type="submit" disabled={busy||(!dirty&&version!==null)}>{busy?t("collection.saving"):t("common.save")}</Button>{message&&<span role={error?"alert":"status"} className={error?"text-up":"text-down"}>{message}</span>}</div>}
 </form>;
}
