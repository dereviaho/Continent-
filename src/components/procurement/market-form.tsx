"use client";
import {useState,Fragment} from "react";
import Link from "next/link";
import {groupMarketRows,marketAmount,marketKey,marketUnit,marketUnits,marketGroupPrice,marketGroupUnit,type MarketRow,type MarketActual,type MarketRestaurant} from "@/lib/market-procurement";
import Decimal from "decimal.js";
const input="w-full rounded-lg border border-line bg-white p-2.5 text-base";
const button="rounded-lg border border-line px-3 py-2 text-sm bg-white";
function Card({row,unit,onSave}:{row:MarketRow;unit:string;onSave:(a:MarketActual,url:string|null)=>void}){
 const currentUnit=marketUnit(row.actual?.unit??row.line.unit),sameActual=unit===currentUnit;
 const [qty,setQty]=useState(row.actual&&sameActual?String(row.actual.quantity):"");
 const [price,setPrice]=useState(row.actual&&sameActual?String(row.actual.unit_price):"");
 const [photo,setPhoto]=useState<File|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const amount=marketAmount(qty,price),comparable=unit===marketUnit(row.line.unit);
 const remaining=comparable?(()=>{try{return Decimal.max(new Decimal(row.line.quantity).minus(qty.replace(",",".")),0).toFixed();}catch{return row.line.quantity;}})():null;
 const previous=marketGroupPrice([row],unit);
 async function save(){
  if(row.isOrdered===false)return;
  setBusy(true);setMessage("");
  try{
   const form=new FormData();
   for(const [k,v] of Object.entries({restaurantId:row.restaurantId,orderDate:row.orderDate,catalogId:row.line.catalogId,row:String(row.line.row),quantity:qty,price,actualUnit:unit,version:String(row.actual?.version??0)}))form.append(k,v);
   if(photo)form.append("photo",photo);
   const response=await fetch("/api/market-procurement",{method:"POST",body:form});
   if(!response.ok){setMessage(response.status===409?"Звіт вже змінено. Оновіть сторінку.":"Перевірте кількість, ціну та фото до 3 МБ.");return;}
   const result=await response.json();onSave(result.actual,result.photoUrl);setPhoto(null);setMessage("Збережено");
  }catch{setMessage("Помилка з’єднання. Спробуйте ще раз.");}finally{setBusy(false);}
 }
 const complete=row.actual&&marketUnit(row.actual.unit)===marketUnit(row.line.unit)&&new Decimal(row.actual.quantity).gte(row.line.quantity);
 const delta=row.actual&&sameActual&&previous?new Decimal(row.actual.unit_price).minus(previous.price):null;
 if(row.isOrdered===false)return <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm"><strong>{row.restaurant}</strong> · {row.line.quantity} {row.line.unit}<p>Чернетка. Віка має позначити «Товар замовлено».</p></div>;
 return <article className={"rounded-xl border bg-white p-3 space-y-2 "+(complete?"border-emerald-500":row.actual?"border-amber-500":"border-line")}>
  <div className="font-medium">{row.restaurant}</div>
  <p className="text-sm">Замовлено: {row.line.quantity} {row.line.unit} · {row.line.supplierName}</p>
  {row.actual&&<p className="text-sm">Збережено: {row.actual.quantity} {row.actual.unit} × {row.actual.unit_price} грн = {row.actual.amount} грн</p>}
  {!comparable&&<p className="rounded bg-amber-50 p-2 text-xs text-amber-900">Фактична одиниця відрізняється від замовленої. Автоматичний перерахунок не виконується; введіть реальну кількість і ціну за {unit}.</p>}
  <div className="grid grid-cols-2 gap-2"><label className="text-sm">Куплено, {unit}<input inputMode="decimal" className={input} value={qty} onChange={e=>setQty(e.target.value)} placeholder="0"/></label><label className="text-sm">Ціна за {unit}, грн<input inputMode="decimal" className={input} value={price} onChange={e=>setPrice(e.target.value)} placeholder="0,00"/></label></div>
  <p className="font-semibold">Сума: {amount??"—"} грн</p>
  {row.actual&&<p className={"text-sm "+(complete?"text-emerald-700":"text-amber-700")}>{complete?"Куплено повністю":marketUnit(row.actual.unit)===marketUnit(row.line.unit)?"Куплено частково":"Факт в іншій одиниці"}{delta?<span> · Зміна ціни: {delta.gt(0)?"+":""}{delta.toFixed(2)} грн</span>:null}</p>}
  {remaining!==null&&<p className="text-xs text-muted">Залишилося купити: {remaining} {row.line.unit}</p>}
  {row.photoUrl&&<a className="text-sm text-blue-700 underline" href={row.photoUrl} target="_blank" rel="noreferrer">Фото чека</a>}
  <label className="block text-sm">Фото чека (необов’язково)<input type="file" accept="image/*" capture="environment" onChange={e=>setPhoto(e.target.files?.[0]??null)} className="block w-full text-xs"/></label>
  <button disabled={amount===null||busy} onClick={save} className="w-full rounded-xl bg-graphite p-3 text-white disabled:opacity-50">{busy?"Збереження…":"Зберегти покупку"}</button>
  {message&&<p role="status" className="text-sm">{message}</p>}
 </article>;
}
export function MarketForm({day,rows,restaurants,supervisor}:{day:string;rows:MarketRow[];restaurants:MarketRestaurant[];supervisor:boolean}){
 const [items,setItems]=useState(rows),[search,setSearch]=useState(""),[opened,setOpened]=useState<string|null>(null),[units,setUnits]=useState<Record<string,string>>({}),[unitBusy,setUnitBusy]=useState<string|null>(null),[unitError,setUnitError]=useState("");
 const groups=groupMarketRows(items).filter(g=>[g.name,g.profitCode].some(x=>x.toLowerCase().includes(search.toLowerCase())));
 async function chooseUnit(key:string,unit:string){
  setUnitBusy(key);setUnitError("");
  try{
   const response=await fetch("/api/market-procurement",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({day,key,unit})});
   if(!response.ok)throw new Error();
   setUnits(old=>({...old,[key]:unit}));setOpened(key);
  }catch{setUnitError("Не вдалося зберегти одиницю. Спробуйте ще раз.");}finally{setUnitBusy(null);}
 }
 const total=items.reduce((sum,r)=>sum.plus(r.actual?.amount??0),new Decimal(0)).toFixed(2);
 return <div className="space-y-4">
  <h1 className="text-xl font-bold">Л — зведена закупівля за готівку</h1>
  <div className="flex flex-wrap items-center gap-3">{supervisor&&<Link href={"/procurement?day="+day} className="text-sm text-blue-700 underline">До всіх заявок</Link>}{items.length>0&&<a href={"/api/market-procurement?day="+day} className={button} download>Вивантажити Л-звіт (PDF)</a>}</div>
  <form method="get" className="flex gap-2 items-center"><input type="date" name="day" defaultValue={day} className={input}/><button className={button}>Відкрити</button></form>
  <p className="text-sm text-muted">Одна позиція на всі ресторани. Натисніть «Заповнити», щоб ввести фактичну кількість і ціну по кожному ресторану. Замовлені кількості зберігаються у вихідних одиницях.</p>
  {supervisor&&items.some(r=>r.isOrdered===false)&&<p className="rounded-lg bg-amber-50 p-2 text-sm">Є чернетки: закупівельник побачить їх після позначки «Товар замовлено».</p>}
  <div className="rounded-xl bg-emerald-50 p-3">Внесено: {items.filter(r=>r.actual).length}/{items.filter(r=>r.isOrdered!==false).length} · <strong>{total} грн</strong></div>
  <input value={search} onChange={e=>setSearch(e.target.value)} className={input} placeholder="Пошук товару або коду"/>
  {unitError&&<p role="alert" className="text-red-700">{unitError}</p>}
  {!groups.length&&<p>На цю дату немає Л-позицій.</p>}
  {groups.length>0&&<div className="overflow-x-auto rounded-xl border border-line bg-white"><table className="w-full min-w-[900px] border-collapse text-sm">
   <thead className="bg-canvas"><tr><th className="sticky left-0 bg-canvas p-2 text-left min-w-40">Назва товару</th><th className="p-2">Од. покупки</th>{restaurants.map(r=><th key={r.id} className="p-2">{r.label}</th>)}<th className="p-2">Всього замовлено</th><th className="p-2">Остання ціна закупівлі</th></tr></thead>
   <tbody>{groups.map(group=>{
    const unit=units[group.key]??marketGroupUnit(group.rows,group.unit);
    const previous=marketGroupPrice(group.rows,unit);
    const expanded=opened===group.key;
    const pending=group.rows.some(r=>r.isOrdered===false);
    return <Fragment key={group.key}><tr className="border-t border-line">
     <td className="sticky left-0 bg-white p-2"><strong>{group.name}</strong><div className="text-xs text-muted">{group.profitCode||"—"}{pending?" · Чернетка":""}</div><button className="mt-1 text-blue-700 underline" type="button" onClick={()=>setOpened(expanded?null:group.key)}>{expanded?"Згорнути":"Заповнити"}</button></td>
     <td className="p-2"><select value={unit} className="rounded-md border border-line p-2" aria-label={"Одиниця покупки "+group.name} disabled={unitBusy!==null} onChange={e=>chooseUnit(group.key,e.target.value)}>{marketUnits(group.unit).map(u=><option key={u} value={u}>{u==="банка"?"банки":u}</option>)}</select></td>
     {restaurants.map(r=><td className="p-2 text-right" key={r.id}>{group.quantities[r.id]??"—"}</td>)}
     <td className="p-2 font-semibold text-right">{group.total} {group.unit||"—"}</td><td className="p-2 text-right">{previous?<><strong>{previous.price} грн/{unit}</strong><div className="text-xs text-muted">{new Date(previous.date).toLocaleDateString("uk-UA",{timeZone:"Europe/Kyiv"})}</div></>:"—"}</td></tr>
     {expanded&&<tr><td colSpan={restaurants.length+4} className="bg-canvas p-3"><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{group.rows.map(row=>{
      const key=marketKey(row.restaurantId,row.line.catalogId,row.line.row);
      return <Card key={key+":"+unit} unit={unit} row={row} onSave={(actual,photoUrl)=>setItems(old=>old.map(x=>marketKey(x.restaurantId,x.line.catalogId,x.line.row)===key?{...x,actual,photoUrl}:x))}/>;
     })}</div></td></tr>}
    </Fragment>;
   })}</tbody>
  </table></div>}
 </div>;
}
