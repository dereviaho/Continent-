"use client";
import { useEffect,useMemo,useState } from "react";
import { useT } from "@/lib/i18n/client";
import { api,ClientApiError,errorText } from "@/lib/client-api";
import { cleanEntries,procurementInput,validateEntries,type ProcurementCatalog,type ProcurementOrder,type Entries,type Entry,type ProcurementRow } from "@/lib/procurement";

type Draft={entries:Entries;version:number|null;dirty:boolean};
const inputStyle="w-full min-w-0 rounded-lg border border-line bg-white px-2 py-2 text-sm";
const buttonStyle="rounded-xl border border-line bg-white px-3 py-2 text-sm font-medium disabled:opacity-50";
const fields=["quantity","balance","consumption","note"] as const;
export function ProcurementForm({restaurants,restaurantId,day,catalogs,orders}:{restaurants:{id:string;name:string}[];restaurantId:string;day:string;catalogs:ProcurementCatalog[];orders:ProcurementOrder[]}){
 const {t}=useT();
 const [tab,setTab]=useState(catalogs[0]?.id??"");
 const [search,setSearch]=useState("");
 const [drafts,setDrafts]=useState<Record<string,Draft>>(()=>Object.fromEntries(catalogs.map(c=>{
  const order=orders.find(o=>o.catalog_id===c.id);
  return [c.id,{entries:order?.entries??{},version:order?.version??null,dirty:false}];
 })));
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");
 const dirty=Object.values(drafts).some(d=>d.dirty);
 const ordered=Object.values(drafts).reduce((sum,d)=>sum+Object.values(d.entries).filter(e=>Number(e.quantity?.replace(",","."))>0).length,0);
 useEffect(()=>{
  const warning=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue="";}};
  window.addEventListener("beforeunload",warning);return()=>window.removeEventListener("beforeunload",warning);
 },[dirty]);
 const catalog=catalogs.find(c=>c.id===tab);
 const rows=useMemo(()=>catalog?.rows.filter(r=>!search.trim()||[r.name,r.supplier,r.profitCode,drafts[tab]?.entries[String(r.row)]?.customName].some(v=>v?.toLowerCase().includes(search.trim().toLowerCase())))??[],[catalog,search,drafts,tab]);
 function update(row:number,key:keyof Entry,value:string){
  setMessage("");setError("");
  setDrafts(old=>{const d=old[tab];return {...old,[tab]:{...d,dirty:true,entries:{...d.entries,[row]:{...d.entries[row],[key]:value}}}}});
 }
 async function save(){
  for(const c of catalogs){
   const draft=drafts[c.id];
   if(!draft.dirty)continue;
   const input=procurementInput.safeParse({restaurantId,catalogId:c.id,day,version:draft.version,entries:cleanEntries(draft.entries)});
   if(!input.success||!validateEntries(c.rows,input.data.entries)){
    setTab(c.id);setSearch("");throw new ClientApiError(422,"validation_error");
   }
   const result=await api<{version:number}>("/api/procurement",{body:input.data});
   setDrafts(old=>({...old,[c.id]:{entries:input.data.entries,version:result.version,dirty:false}}));
  }
 }
 async function submit(exportPdf:boolean){
  setBusy(true);setError("");setMessage("");
  try{
   await save();
   setMessage(t("common.saved"));
   if(exportPdf){
    const response=await fetch("/api/procurement/export?"+new URLSearchParams({restaurant:restaurantId,day}),{cache:"no-store"});
    if(!response.ok){const json=await response.json().catch(()=>({}));throw new ClientApiError(response.status,json.error??"internal_error");}
    const url=URL.createObjectURL(await response.blob());
    const a=document.createElement("a");a.href=url;a.download="procurement-"+day+".pdf";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
   }
  }catch(e){setError(errorText(t,e));}finally{setBusy(false);}
 }
 function field(r:ProcurementRow,key:typeof fields[number]|"customName"){
  return <input className={inputStyle} value={drafts[tab]?.entries[r.row]?.[key]??""} disabled={busy}
   aria-label={t(key==="customName"?"common.name":key==="note"?"common.comment":"procurement."+key)+" · "+(r.name||t("procurement.line",{n:r.row}))}
   inputMode={key==="note"||key==="customName"?"text":"decimal"} maxLength={key==="note"||key==="customName"?1000:15}
   onChange={e=>update(r.row,key,e.target.value)}/>;
 }
 const label=(key:typeof fields[number])=>t(key==="note"?"common.comment":"procurement."+key);
 return <div className="space-y-4">
  <form method="get" action="/procurement" className="flex flex-wrap items-end gap-2" onSubmit={e=>{if(dirty&&!window.confirm(t("procurement.unsaved")))e.preventDefault();}}>
   <label className="text-xs text-muted">{t("nav.restaurants")}<select name="restaurant" defaultValue={restaurantId} className="block min-h-10 rounded-xl border border-line bg-white px-3 text-sm">{restaurants.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
   <label className="text-xs text-muted">{t("common.date")}<input name="day" type="date" defaultValue={day} required className="block min-h-10 rounded-xl border border-line bg-white px-3 text-sm"/></label>
   <button disabled={busy} className={buttonStyle}>{t("common.open")}</button>
  </form>
  {!catalogs.length?<p className="rounded-xl bg-white p-4 text-sm">{t("procurement.noCatalog")}</p>:<>
   <p className="text-sm text-muted">{t("procurement.instructions")}</p>
   <div className="flex flex-wrap gap-2">{catalogs.map(c=><button key={c.id} type="button" onClick={()=>{setTab(c.id);setSearch("");}} className={buttonStyle+" "+(tab===c.id?"bg-graphite! text-white":"")}>{c.title}{drafts[c.id]?.dirty?" •":""}</button>)}</div>
   <div className="flex flex-wrap items-center gap-2"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={t("common.search")} className="min-w-40 flex-1 rounded-xl border border-line bg-white p-3 text-sm"/><span className="text-sm text-muted">{t("procurement.quantityCount",{n:ordered})}</span></div>
   <div className="hidden overflow-x-auto rounded-xl border border-line bg-white lg:block"><table className="w-full min-w-[1080px] border-collapse text-sm">
    <thead><tr className="bg-canvas text-left">{["procurement.supplier","common.name","procurement.weight","procurement.kg","procurement.unit",...fields.map(k=>k==="note"?"common.comment":"procurement."+k)].map((key,i)=><th key={key} className="border-b border-line p-2">{i===1?<>{t(key)} / Profit</>:t(key)}</th>)}</tr></thead>
    <tbody>{rows.map(r=><tr key={r.row} className="border-b border-line last:border-0">
     <td className="p-2">{r.supplier||"—"}</td><td className="min-w-48 p-2">{r.name||field(r,"customName")}<div className="text-xs text-muted">{r.profitCode||t("procurement.missing")}</div></td>
     <td className="p-2">{r.averageWeight||"—"}</td><td className="p-2">{r.kg||"—"}</td><td className="p-2">{r.unit||"—"}</td>
     {fields.map(k=><td key={k} className={k==="note"?"min-w-32 p-1":"w-24 p-1"}>{field(r,k)}</td>)}
    </tr>)}</tbody></table></div>
   <div className="space-y-2 lg:hidden">{rows.map(r=><div key={r.row} className="rounded-xl border border-line bg-white p-3">
     <div className="text-xs text-muted">{r.supplier||"—"} · {r.profitCode||t("procurement.missing")}</div>
     <div className="my-1 font-medium">{r.name||field(r,"customName")}</div>
     <p className="text-xs text-muted">{t("procurement.weight")}: {r.averageWeight||"—"} · {t("procurement.kg")}: {r.kg||"—"} · {t("procurement.unit")}: {r.unit||"—"}</p>
     <div className="mt-2 grid grid-cols-3 gap-2">{fields.map(k=><label key={k} className={"text-xs text-muted "+(k==="note"?"col-span-3":"")}>{label(k)}{field(r,k)}</label>)}</div>
   </div>)}</div>
   <div className="sticky bottom-16 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3 lg:bottom-2">
    <button disabled={!dirty||busy} onClick={()=>submit(false)} className={buttonStyle}>{busy?t("common.saving"):t("procurement.saveAll")}</button>
    <button disabled={!ordered||busy} onClick={()=>submit(true)} className="rounded-xl bg-graphite px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{t("procurement.export")}</button>
    {error?<span role="alert" className="text-sm text-red-700">{error}</span>:message?<span role="status" className="text-sm text-green-700">{message}</span>:dirty?<span className="text-xs text-muted">{t("procurement.dirty")}</span>:null}
   </div>
  </>}
 </div>;
}
