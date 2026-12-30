"use client";
import { useEffect,useMemo,useState } from "react";
import { useRouter } from "next/navigation";
import { receiptLineKey,type ProcurementRequest,type RequestProgress } from "@/lib/procurement-receipts";
import { useT } from "@/lib/i18n/client";
import { api,ClientApiError,errorText } from "@/lib/client-api";
import { cleanEntries,procurementRowVisible,procurementMethod,effectivePurchaseMethod,procurementInput,procurementEntryIssues,validateEntries,type ProcurementIssue,type ProcurementCatalog,type ProcurementOrder,type Entries,type Entry,type ProcurementRow,type ProcurementSupplier } from "@/lib/procurement";

import { analysisKey,type SupplierAnalysis } from "@/lib/procurement-supplier-analysis";
import { formatMoney,formatNumber } from "@/lib/money";

type Draft={entries:Entries;version:number|null;dirty:boolean};
const inputStyle="w-full min-w-0 rounded-lg border border-line bg-white px-2 py-2 text-sm";
const buttonStyle="rounded-xl border border-line bg-white px-3 py-2 text-sm font-medium disabled:opacity-50";
const allFields=["quantity","balance","consumption","note"] as const;
export function ProcurementForm({restaurants,restaurantId,day,catalogs,orders,suppliers=[],analysis={},supplierError=false,historyError=false,request=null,progress={},receiptError=false,canMarkOrdered=false,canExportAll=false,restricted=false}:{restaurants:{id:string;name:string}[];restaurantId:string;day:string;catalogs:ProcurementCatalog[];orders:ProcurementOrder[];suppliers?:ProcurementSupplier[];analysis?:SupplierAnalysis;supplierError?:boolean;historyError?:boolean;request?:ProcurementRequest|null;progress?:RequestProgress;receiptError?:boolean;canMarkOrdered?:boolean;canExportAll?:boolean;restricted?:boolean}){
 const {t,locale}=useT();
 const fields=restricted?allFields.filter(k=>k!=="consumption"):allFields;
 const router=useRouter();
 const [localRequest,setLocalRequest]=useState<ProcurementRequest|null>(null);
 const placed=request??localRequest;
 const locked=!!placed||receiptError;
 useEffect(()=>{
  if(!placed)return;
  const timer=window.setInterval(()=>{if(!document.hidden)router.refresh();},30000);
  return()=>window.clearInterval(timer);
 },[placed,router]);
 const [supplierPicker,setSupplierPicker]=useState<{tab:string;row:number;layout:"desktop"|"mobile"}|null>(null);
 const supplierDirectory=useMemo(()=>new Map(suppliers.map(s=>[s.id,s])),[suppliers]);
 const activeSuppliers=useMemo(()=>suppliers.filter(s=>!s.is_archived),[suppliers]);
 const [tab,setTab]=useState(catalogs[0]?.id??"");
 const [search,setSearch]=useState("");
 const [showHidden,setShowHidden]=useState(false);
 const [visibilityOverrides,setVisibilityOverrides]=useState<Record<string,boolean>>({});
 const [visibilityBusy,setVisibilityBusy]=useState<string|null>(null);
 const hiddenKey=(catalogId:string,row:number)=>catalogId+":"+row;
 const [drafts,setDrafts]=useState<Record<string,Draft>>(()=>Object.fromEntries(catalogs.map(c=>{
  const order=orders.find(o=>o.catalog_id===c.id);
  return [c.id,{entries:order?.entries??{},version:order?.version??null,dirty:false}];
 })));
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");
 const [focusTarget,setFocusTarget]=useState<{catalogId:string;issue:ProcurementIssue}|null>(null);
 const issuesByTab=useMemo(()=>Object.fromEntries(catalogs.map(c=>[c.id,procurementEntryIssues(c.rows,drafts[c.id]?.entries??{})])),[catalogs,drafts]);
 const issueCount=Object.values(issuesByTab).reduce((sum,issues)=>sum+issues.length,0);
 const currentIssues=issuesByTab[tab]??[];
 const issueKey=(row:string,field:keyof Entry|null)=>row+":"+field;
 const fieldIssues=new Map(currentIssues.map(issue=>[issueKey(issue.row,issue.field),issue]));
 function focusFirstIssue(){
  const target=catalogs.find(c=>issuesByTab[c.id]?.length);
  if(!target)return false;
  setTab(target.id);setSearch("");
  setFocusTarget({catalogId:target.id,issue:issuesByTab[target.id][0]});
  return true;
 }
 useEffect(()=>{
  if(!focusTarget||busy||tab!==focusTarget.catalogId)return;
  const inputs=document.querySelectorAll<HTMLElement>("[data-procurement-field]");
  const field=Array.from(inputs).find(input=>input.dataset.procurementCatalog===focusTarget.catalogId&&input.dataset.procurementRow===focusTarget.issue.row&&input.dataset.procurementField===focusTarget.issue.field&&input.getClientRects().length>0);
  if(field){field.focus({preventScroll:true});field.scrollIntoView({block:"center",behavior:"smooth"});}
  setFocusTarget(null);
 },[focusTarget,busy,tab,search]);
 const dirty=Object.values(drafts).some(d=>d.dirty);
 const ordered=Object.values(drafts).reduce((sum,d)=>sum+Object.values(d.entries).filter(e=>Number(e.quantity?.replace(",","."))>0).length,0);
 useEffect(()=>{
  const warning=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue="";}};
  window.addEventListener("beforeunload",warning);return()=>window.removeEventListener("beforeunload",warning);
 },[dirty]);
 const catalog=catalogs.find(c=>c.id===tab);
 const rows=useMemo(()=>catalog?.rows.map(r=>({...r,hidden:visibilityOverrides[tab+":"+r.row]??r.hidden})).filter(r=>procurementRowVisible(r,drafts[tab]?.entries[String(r.row)],showHidden&&canExportAll)&&(!search.trim()||[r.name,r.profitCode,drafts[tab]?.entries[String(r.row)]?.customName,...(restricted?[]:[r.supplier,supplierDirectory.get(drafts[tab]?.entries[String(r.row)]?.supplierId??"")?.name])].some(v=>v?.toLowerCase().includes(search.trim().toLowerCase()))))??[],[catalog,search,drafts,tab,supplierDirectory,visibilityOverrides,showHidden,canExportAll,restricted]);
 const hiddenCount=catalog?.rows.filter(r=>visibilityOverrides[hiddenKey(tab,r.row)]??r.hidden).length??0;
 async function toggleVisibility(r:ProcurementRow){
  if(!canMarkOrdered||visibilityBusy||busy)return;
  const catalogId=tab,key=hiddenKey(catalogId,r.row),hidden=!r.hidden;
  setVisibilityBusy(key);setError("");setMessage("");
  try{const result=await api<{hidden:boolean}>("/api/procurement/visibility",{body:{restaurantId,catalogId,row:r.row,hidden}});setVisibilityOverrides(old=>({...old,[key]:result.hidden}));setMessage(result.hidden?(locale==="ru"?"Товар скрыт":"Товар приховано"):(locale==="ru"?"Товар восстановлен":"Товар відновлено"));router.refresh();}
  catch(e){setError(errorText(t,e));}finally{setVisibilityBusy(null);}
 }
 function visibilityControl(r:ProcurementRow){
  return <div className="mt-1 flex flex-wrap items-center gap-2">{r.hidden&&<span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">{locale==="ru"?"Скрыт в каталоге":"Приховано в каталозі"}</span>}{canMarkOrdered&&<button type="button" disabled={busy||visibilityBusy!==null} onClick={()=>toggleVisibility(r)} className="rounded border border-line px-2 py-1 text-xs font-medium disabled:opacity-50">{r.hidden?(locale==="ru"?"Показать товар":"Показати товар"):(locale==="ru"?"Скрыть товар":"Приховати товар")}</button>}</div>;
 }
 function update(row:number,key:keyof Entry,value:string){
  if(restricted&&(key==="supplierId"||key==="purchaseMethod"||key==="consumption"))return;
  setMessage("");setError("");
  setDrafts(old=>{const d=old[tab];return {...old,[tab]:{...d,dirty:true,entries:{...d.entries,[row]:{...d.entries[row],[key]:value}}}}});
 }
 async function save(){
  const versions:Record<string,number>=Object.fromEntries(Object.entries(drafts).flatMap(([id,d])=>d.version===null?[]:[[id,d.version]]));
  // Validate every tab before the first write, so an invalid later tab cannot partially save an order.
  const pending=catalogs.flatMap(c=>{
   const draft=drafts[c.id];
   if(!draft.dirty)return [];
   const input=procurementInput.safeParse({restaurantId,catalogId:c.id,day,version:draft.version,entries:cleanEntries(draft.entries)});
   if(!input.success||!validateEntries(c.rows,input.data.entries)){
    setTab(c.id);setSearch("");throw new ClientApiError(422,"validation_error");
   }
   return [{c,input:input.data}];
  });
  for(const {c,input} of pending){
   const result=await api<{version:number}>("/api/procurement",{body:input});
   versions[c.id]=result.version;
   setDrafts(old=>({...old,[c.id]:{entries:input.entries,version:result.version,dirty:false}}));
  }
  return versions;
 }
 async function submit(exportPdf:boolean,all=false){
  setError("");setMessage("");
  if(!placed&&focusFirstIssue()){setError(t("procurement.fixFields"));return;}
  setBusy(true);
  try{
   if(!placed)await save();
   setMessage(t("common.saved"));
   if(exportPdf){
    const response=await fetch("/api/procurement/export?"+new URLSearchParams({restaurant:all?"all":restaurantId,day}),{cache:"no-store"});
    if(!response.ok){const json=await response.json().catch(()=>({}));throw new ClientApiError(response.status,json.error??"internal_error");}
    const url=URL.createObjectURL(await response.blob());
    const a=document.createElement("a");a.href=url;a.download="procurement-"+(all?"all-":"")+day+".pdf";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
   }
  }catch(e){setError(e instanceof ClientApiError&&e.code==="procurement_hidden_row"?(locale==="ru"?"Товар скрыт. Обнови список или попроси Вику открыть позицию.":"Товар приховано. Оновіть список або попросіть Віку відкрити позицію."):errorText(t,e));}finally{setBusy(false);}
 }
 async function markOrdered(){
  if(!canMarkOrdered||locked||busy)return;
  setError("");setMessage("");
  if(focusFirstIssue()){setError(t("procurement.fixFields"));return;}
  const unresolved=catalogs.flatMap(c=>c.rows.filter(r=>{const e=drafts[c.id]?.entries[r.row];return Number(e?.quantity?.replace(",","."))>0&&["either","unknown"].includes(effectivePurchaseMethod(r.kg,e?.purchaseMethod));}));
  if(unresolved.length){setError("Оберіть М або Л для всіх замовлених позицій: "+unresolved.length);return;}
  if(!window.confirm(t("procurement.markConfirm")))return;
  setBusy(true);
  try{
   const versions=await save();
   const marked=await api<ProcurementRequest>("/api/procurement/request",{body:{restaurantId,day,versions}});
   setLocalRequest(marked);setMessage(t("procurement.marked"));router.refresh();
  }catch(e){setError(e instanceof ClientApiError&&e.code==="procurement_hidden_row"?(locale==="ru"?"Товар скрыт. Обнови список или попроси Вику открыть позицию.":"Товар приховано. Оновіть список або попросіть Віку відкрити позицію."):errorText(t,e));}finally{setBusy(false);}
 }
 function methodField(r:ProcurementRow){
  const marker=procurementMethod(r.kg),choice=drafts[tab]?.entries[r.row]?.purchaseMethod;
  const method=effectivePurchaseMethod(r.kg,choice);
  if(locked||(!canMarkOrdered&&(marker==="online"||marker==="cash")))return <span>{method==="online"?"М":method==="cash"?"Л":r.kg||"—"}</span>;
  return <select aria-label={"Спосіб закупівлі · "+r.name} value={choice??""} disabled={busy||locked} className={inputStyle} onChange={e=>update(r.row,"purchaseMethod",e.target.value)}>
   <option value="">{marker==="online"?"М — за шаблоном":marker==="cash"?"Л — за шаблоном":marker==="either"?"М/Л — обрати":"Обрати М/Л"}</option><option value="online">М — онлайн</option><option value="cash">Л — готівка</option>
  </select>;
 }
 function progressFor(r:ProcurementRow){return progress[receiptLineKey(tab,r.row)];}
 function rowColor(r:ProcurementRow){
  const state=progressFor(r)?.state;
  return state==="received"?"bg-emerald-50 border-l-4 border-l-emerald-600":state?"bg-red-50 border-l-4 border-l-red-600":"";
 }
 function receiptBadge(r:ProcurementRow){
  const item=progressFor(r);
  if(!placed||!item||receiptError)return null;
  return <div className={"mt-1 rounded-md p-1.5 text-xs font-medium "+(item.state==="received"?"bg-emerald-100 text-emerald-900":"bg-red-100 text-red-900")}>
   {t(item.state==="received"?"procurement.received":item.state==="unmatched"?"procurement.unmatched":"procurement.notReceived")}
   <div>{t("procurement.receiptAmounts",{received:formatNumber(item.received,locale,4),ordered:formatNumber(item.ordered,locale,4),unit:r.unit})}</div>
   {item.state==="missing"&&<div>{t("procurement.remaining",{n:formatNumber(item.remaining,locale,4),unit:r.unit})}</div>}
  </div>;
 }
 function field(r:ProcurementRow,key:typeof allFields[number]|"customName",layout:"desktop"|"mobile"){
  const issue=fieldIssues.get(issueKey(String(r.row),key));
  const id="procurement-"+tab+"-"+r.row+"-"+key+"-"+layout+"-error";
  return <span className="block">
   <input className={inputStyle+(issue?" !border-red-600 !bg-red-50 ring-1 ring-red-600":"")} value={drafts[tab]?.entries[r.row]?.[key]??""} disabled={busy||locked||(r.hidden&&key==="quantity"&&!Number(drafts[tab]?.entries[r.row]?.quantity?.replace(",",".")))}
    aria-label={t(key==="customName"?"common.name":key==="note"?"common.comment":"procurement."+key)+" · "+(r.name||t("procurement.line",{n:r.row}))}
    aria-invalid={issue?true:undefined} aria-describedby={issue?id:undefined}
    data-procurement-field={key} data-procurement-row={r.row} data-procurement-catalog={tab}
    inputMode={key==="note"||key==="customName"?"text":"decimal"} maxLength={key==="note"||key==="customName"?1000:15}
    onChange={e=>update(r.row,key,e.target.value)}/>
   {issue&&<span id={id} className="mt-1 block break-words text-xs font-medium text-red-700">{t("procurement."+issue.reason)}</span>}
  </span>;
 }
 function supplierField(r:ProcurementRow,layout:"desktop"|"mobile"){
  const id=drafts[tab]?.entries[r.row]?.supplierId??"";
  const selected=id?supplierDirectory.get(id):undefined;
  const current=id?(selected?.name??t("procurement.supplierUnavailable")):(r.supplier||"—");
  const same=activeSuppliers.filter(s=>s.name.trim().toLocaleLowerCase("uk")===r.supplier.trim().toLocaleLowerCase("uk"));
  const entity=id?selected:same.length===1?same[0]:undefined;
  const key=analysisKey(r);
  const stats=key?analysis[key]??[]:[];
  const best=stats.length>1?stats[0]:undefined;
  const known=stats.length===1?stats[0]:undefined;
  const hint=best??known;
  const expanded=supplierPicker?.tab===tab&&supplierPicker.row===r.row&&supplierPicker.layout===layout;
  const issue=fieldIssues.get(issueKey(String(r.row),"supplierId"));
  const optionLabel=(s:ProcurementSupplier)=>{
   const history=stats.find(stat=>stat.supplierId===s.id);
   return s.name+(s.legalType?" · "+(s.legalType==="fop"?"ФОП":"ТОВ"):"")+(s.edrpou?" · "+s.edrpou:"")+(history?" · "+formatMoney(history.avgPrice,locale)+"/"+history.unit+" · "+formatNumber(history.quantity,locale)+" "+history.unit:"");
  };
  return <div className="min-w-0 space-y-1">
   <button type="button" disabled={busy||supplierError||locked} onClick={()=>setSupplierPicker(expanded?null:{tab,row:r.row,layout})}
    className={inputStyle+" text-left break-words "+(issue?"!border-red-600 !bg-red-50":"")}
    aria-label={t("procurement.chooseSupplier")+" · "+(r.name||t("procurement.line",{n:r.row}))} aria-expanded={expanded}
    data-procurement-field="supplierId" data-procurement-row={r.row} data-procurement-catalog={tab}>{current} <span className="text-muted">▾</span>{!locked&&<span className="mt-1 block text-xs font-medium text-blue-700">{t("procurement.chooseSupplier")}</span>}</button>
   {expanded&&<select value={id} onChange={e=>{update(r.row,"supplierId",e.target.value);setSupplierPicker(null);}} className={inputStyle} aria-label={t("procurement.chooseSupplier")} disabled={busy||locked}>
    <option value="">{t("procurement.templateSupplier")}: {r.supplier||"—"}</option>
    {id&&(!selected||selected.is_archived)&&<option value={id} disabled>{current}</option>}
    {stats.filter(stat=>supplierDirectory.has(stat.supplierId)).map(stat=>{const s=supplierDirectory.get(stat.supplierId)!;return <option key={s.id} value={s.id}>{(best?.supplierId===s.id?"★ ":"")+optionLabel(s)}</option>;})}
    {activeSuppliers.filter(s=>!stats.some(stat=>stat.supplierId===s.id)).map(s=><option key={s.id} value={s.id}>{optionLabel(s)}</option>)}
   </select>}
   <div className="text-xs text-muted">{t("procurement.legalEntity")}: {entity?.legalType?(entity.legalType==="fop"?"ФОП":"ТОВ")+(entity.edrpou?" · "+entity.edrpou:""):t("procurement.noLegalEntity")}</div>
   {expanded&&!locked&&<label className="block text-xs text-muted">{t("procurement.chooseLegalEntity")}
    <select aria-label={t("procurement.chooseLegalEntity")} className={inputStyle} value={entity?.legalType?entity.id:""} disabled={busy||supplierError} onChange={e=>{if(e.target.value){update(r.row,"supplierId",e.target.value);setSupplierPicker(null);}}}>
     <option value="">{t("procurement.chooseLegalEntity")}</option>
     {(["fop","tov"] as const).map(type=><optgroup key={type} label={type==="fop"?"ФОП":"ТОВ"}>{activeSuppliers.filter(s=>s.legalType===type).map(s=><option key={s.id} value={s.id}>{optionLabel(s)}</option>)}</optgroup>)}
    </select>
   </label>}
   {issue&&<span className="block text-xs text-red-700">{t("procurement."+issue.reason)}</span>}
   {hint&&!historyError&&<div className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-900">
    <div className="font-medium">{t(best?"procurement.recommended":"procurement.historyOne")}: {supplierDirectory.get(hint.supplierId)?.name}</div>
    <div>{formatMoney(hint.avgPrice,locale)}/{hint.unit} · {formatNumber(hint.quantity,locale)} {hint.unit} · {t("procurement.historyInvoices",{n:hint.invoices})}</div>
    <div>{t("procurement.historyLatest")}: {hint.latestDate}{hint.pack?" · "+hint.pack:""}</div>
    {id!==hint.supplierId&&<button type="button" disabled={busy||supplierError||locked} onClick={()=>update(r.row,"supplierId",hint.supplierId)} className="mt-1 rounded border border-emerald-600 px-2 py-1 font-medium">{t("procurement.chooseThis")}</button>}
   </div>}
   {!hint&&!historyError&&!supplierError&&<div className="text-xs text-muted">{t("procurement.noComparableHistory")}</div>}
  </div>;
 }
 const label=(key:typeof allFields[number])=>t(key==="note"?"common.comment":"procurement."+key);
 return <div className="space-y-4">
  <form method="get" action="/procurement" className="flex flex-wrap items-end gap-2" onSubmit={e=>{if(dirty&&!window.confirm(t("procurement.unsaved")))e.preventDefault();}}>
   <label className="text-xs text-muted">{t("nav.restaurants")}<select name="restaurant" defaultValue={restaurantId} className="block min-h-10 rounded-xl border border-line bg-white px-3 text-sm">{restaurants.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
   <label className="text-xs text-muted">{t("common.date")}<input name="day" type="date" defaultValue={day} required className="block min-h-10 rounded-xl border border-line bg-white px-3 text-sm"/></label>
   <button disabled={busy} className={buttonStyle}>{t("common.open")}</button>
  </form>
  {!catalogs.length?<p className="rounded-xl bg-white p-4 text-sm">{t("procurement.noCatalog")}</p>:<>
   <p className="text-sm text-muted">{restricted?(locale==="ru"?"Заполните нужные позиции. PDF содержит только заказанные товары.":locale==="en"?"Fill in the items you need. PDF includes ordered items only.":"Заповніть потрібні позиції. PDF містить лише замовлені товари."):t("procurement.instructions")}</p>
   {!restricted&&<><p className="text-xs text-muted">{t("procurement.historyExplanation")}</p>
   <p className="text-sm text-muted">М — онлайн-закупівля, Л — закупівля за готівку. Для М/Л оберіть спосіб.</p></>}
   {canExportAll&&<label className="flex w-fit items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm"><input type="checkbox" checked={showHidden} onChange={e=>setShowHidden(e.target.checked)}/>{locale==="ru"?"Показать скрытые":"Показати приховані"} ({hiddenCount})</label>}
   {canMarkOrdered&&<p className="text-xs text-muted">{locale==="ru"?"Скрытие относится только к выбранному ресторану. Сохранённые позиции и оформленные заказы остаются.":"Приховування стосується тільки обраного ресторану. Збережені позиції та оформлені замовлення залишаються."}</p>}
   {placed&&<div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm"><div className="font-semibold text-emerald-900">{t("procurement.marked")}</div><div>{t("procurement.receiptExplanation")}</div></div>}
   {receiptError&&<p role="alert" className="text-red-700">{t("procurement.receiptLoadError")}</p>}
   {supplierError||historyError?<p role="alert" className="text-sm text-red-700">{t(supplierError?"procurement.supplierLoadError":"procurement.historyLoadError")}</p>:null}
   <div className="flex flex-wrap gap-2">{catalogs.map(c=><button key={c.id} type="button" onClick={()=>{setTab(c.id);setSearch("");}} className={buttonStyle+" "+(tab===c.id?"bg-graphite! text-white":"")+(issuesByTab[c.id]?.length?" !border-red-600 ring-1 ring-red-600":"")}>{c.title}{drafts[c.id]?.dirty?" •":""}{issuesByTab[c.id]?.length?<span className={"ml-1 rounded-full px-1.5 py-0.5 text-xs "+(tab===c.id?"bg-white text-red-700":"bg-red-50 text-red-700")}>! {issuesByTab[c.id].length}</span>:null}</button>)}</div>
   <div className="flex flex-wrap items-center gap-2"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={t("common.search")} className="min-w-40 flex-1 rounded-xl border border-line bg-white p-3 text-sm"/><span className="text-sm text-muted">{t("procurement.quantityCount",{n:ordered})}</span></div>
   {issueCount>0&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800"><span>{t("procurement.errorCount",{n:issueCount})}</span><button type="button" onClick={focusFirstIssue} disabled={busy} className="rounded-lg border border-red-400 px-3 py-2 font-medium">{t("procurement.firstError")}</button></div>}
   {currentIssues.some(issue=>issue.field===null||issue.reason==="unexpectedName")&&<p role="alert" className="text-sm text-red-700">{t("procurement.unknownRow")}</p>}
   <div className="hidden overflow-x-auto rounded-xl border border-line bg-white lg:block"><table className={"w-full border-collapse text-sm "+(restricted?"min-w-[700px]":"min-w-[1080px]")}>
    <thead><tr className="bg-canvas text-left">{[...(!restricted?["procurement.supplier"]:[]),"common.name","procurement.weight",...(!restricted?["procurement.kg"]:[]),"procurement.unit",...fields.map(k=>k==="note"?"common.comment":"procurement."+k)].map(key=><th key={key} className="border-b border-line p-2">{key==="common.name"?<>{t(key)} / Profit</>:t(key)}</th>)}</tr></thead>
    <tbody>{rows.map(r=><tr key={r.row} className={"border-b border-line last:border-0 "+rowColor(r)}>
     {!restricted&&<td className="min-w-48 p-2">{supplierField(r,"desktop")}</td>}<td className="min-w-48 p-2">{r.name.trim()||field(r,"customName","desktop")}<div className="text-xs text-muted">{r.profitCode||t("procurement.missing")}</div>{visibilityControl(r)}{receiptBadge(r)}</td>
     <td className="p-2">{r.averageWeight||"—"}</td>{!restricted&&<td className="p-2">{methodField(r)}</td>}<td className="p-2">{r.unit||"—"}</td>
     {fields.map(k=><td key={k} className={k==="note"?"min-w-32 p-1":"w-24 p-1"}>{field(r,k,"desktop")}</td>)}
    </tr>)}</tbody></table></div>
   <div className="space-y-2 lg:hidden">{rows.map(r=><div key={r.row} className={"rounded-xl border border-line p-3 "+(rowColor(r)||"bg-white")}>
     <div className="text-xs text-muted">{r.profitCode||t("procurement.missing")}</div>{!restricted&&<div className="mt-1">{supplierField(r,"mobile")}</div>}
     <div className="my-1 font-medium">{r.name.trim()||field(r,"customName","mobile")}</div>{visibilityControl(r)}{receiptBadge(r)}
     <p className="text-xs text-muted">{t("procurement.weight")}: {r.averageWeight||"—"} · {t("procurement.unit")}: {r.unit||"—"}</p>{!restricted&&<div className="mt-1 text-xs text-muted">М/Л: {methodField(r)}</div>}
     <div className={"mt-2 grid gap-2 "+(restricted?"grid-cols-2":"grid-cols-3")}>{fields.map(k=><label key={k} className={"text-xs text-muted "+(k==="note"?(restricted?"col-span-2":"col-span-3"):"")}>{label(k)}{field(r,k,"mobile")}</label>)}</div>
   </div>)}</div>
   <div className="sticky bottom-16 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3 lg:bottom-2">
    {!placed&&<button disabled={!dirty||busy||locked} onClick={()=>submit(false)} className={buttonStyle}>{busy?t("common.saving"):t("procurement.saveAll")}</button>}
    {canMarkOrdered&&!placed&&<button disabled={!ordered||busy||locked} onClick={markOrdered} className="rounded-xl border border-emerald-600 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900 disabled:opacity-50">{t("procurement.markOrder")}</button>}
    <button disabled={(!ordered&&!issueCount)||busy||receiptError} onClick={()=>submit(true)} className="rounded-xl bg-graphite px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{t("procurement.export")}</button>
    {canExportAll&&<button disabled={busy||receiptError} onClick={()=>submit(true,true)} className={buttonStyle}>{t("procurement.exportAll")}</button>}
    {error?<span role="alert" className="text-sm text-red-700">{error}</span>:message?<span role="status" className="text-sm text-green-700">{message}</span>:dirty?<span className="text-xs text-muted">{t("procurement.dirty")}</span>:null}
   </div>
  </>}
 </div>;
}
