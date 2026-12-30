"use client";
import {useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
export type BanquetReminder={id:string;restaurant_id:string;report_date:string;banquet_date:string;amount:string|number;note:string};
const date=(d:string)=>d.split("-").reverse().join(".");
export function BanquetReminders({reminders,names,today}:{reminders:BanquetReminder[];names:Record<string,string>;today:string}){
 const [busy,setBusy]=useState<string|null>(null),[err,setErr]=useState(false);
 const router=useRouter();
 async function read(id:string){
  setBusy(id);setErr(false);
  try{const res=await fetch("/api/collection/banquet-reminders",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({id})});if(!res.ok)throw new Error();router.refresh();}
  catch{setErr(true);}finally{setBusy(null);}
 }
 if(!reminders.length)return null;
 return <section id="banquet-notices" className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3">
  <h2 className="font-semibold">Нагадування про банкети ({reminders.length})</h2>
  {reminders.map(r=><article key={r.id} className="rounded-lg bg-white border border-amber-200 p-3 space-y-1">
   <div className="font-semibold">{r.banquet_date===today?"Сьогодні банкет":"Банкет "+date(r.banquet_date)} · {names[r.restaurant_id]??"Ресторан"}</div>
   <div className="text-sm">Дата банкету: {date(r.banquet_date)}</div>
   <div className="text-sm">Запис про банкет внесено {date(r.report_date)}: <strong>{Number(r.amount).toLocaleString("uk-UA",{minimumFractionDigits:2,maximumFractionDigits:2})} грн</strong></div>
   {r.note&&<p className="whitespace-pre-wrap text-sm text-muted">{r.note}</p>}
   <div className="flex flex-wrap items-center justify-between gap-2"><Link href={"/collection?day="+r.report_date+"&restaurant="+r.restaurant_id} className="text-sm text-blue-700 underline">Відкрити інкасацію</Link><button className="rounded-lg border border-line px-3 py-2 text-sm disabled:opacity-50" disabled={busy!==null} onClick={()=>read(r.id)}>Прочитано</button></div>
  </article>)}
  {err&&<p role="alert" className="text-red-700 text-sm">Не вдалося позначити прочитаним. Спробуйте ще раз.</p>}
 </section>;
}
