"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
type Locale="uk"|"ru"|"en";
const copy={
  uk:{title:"Передача у Profit",approve:"Підтвердити для Profit",waiting:"Очікує погодження Юлії",queued:"У черзі",processing:"Перевіряється",review:"Потрібна звірка",sent:"Передано у Profit",existing:"Вже є у Profit",excluded:"Госптовари · не передаються",error:"Не вдалося погодити. Оновіть сторінку і перевірте накладну."},
  ru:{title:"Передача в Profit",approve:"Подтвердить для Profit",waiting:"Ожидает подтверждения Юлии",queued:"В очереди",processing:"Проверяется",review:"Требуется сверка",sent:"Передано в Profit",existing:"Уже есть в Profit",excluded:"Хозтовары · не передаются",error:"Не удалось подтвердить. Обновите страницу и проверьте накладную."},
  en:{title:"Profit transfer",approve:"Approve for Profit",waiting:"Awaiting accountant approval",queued:"Queued",processing:"Checking",review:"Needs review",sent:"Transferred to Profit",existing:"Already in Profit",excluded:"Household supplies · excluded",error:"Approval failed. Refresh and review the invoice."},
};
type Job={status:string;reason:string|null;destination_voucher_id:string|null;write_started:boolean};
export function ProfitSyncStatus({invoiceId,version,job,canApprove,locale}:{invoiceId:string;version:number;job:Job|null;canApprove:boolean;locale:Locale}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),router=useRouter(),t=copy[locale];
  const status=job?.status??"waiting";
  const label=t[status as keyof typeof t]??status;
  async function approve(){
    setBusy(true);setError("");
    try {
      const r=await fetch("/api/invoices/"+invoiceId+"/profit-sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({version})});
      if(!r.ok)throw new Error();
      router.refresh();
    }catch{setError(t.error)}finally{setBusy(false)}
  }
  return <section className="mb-4 rounded-xl border border-line bg-white px-4 py-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-medium">{t.title}</p><p className="text-muted">{label}{job?.destination_voucher_id?" · ID "+job.destination_voucher_id:""}</p></div>{canApprove&&!job?.destination_voucher_id&&!job?.write_started&&["waiting","review"].includes(status)?<Button onClick={approve} disabled={busy}>{t.approve}</Button>:null}</div>
    {job?.reason?<p className="mt-2 text-muted">{job.reason}</p>:null}{error?<p className="mt-2 text-red-700">{error}</p>:null}
  </section>;
}
