"use client";
import {useState} from "react";
import Link from "next/link";
import {marketAmount,marketKey,type MarketRow,type MarketActual} from "@/lib/market-procurement";
import Decimal from "decimal.js";
const input="w-full rounded-lg border border-line bg-white p-2.5 text-base";
function Card({row,onSave}:{row:MarketRow;onSave:(a:MarketActual,url:string|null)=>void}){
 const [qty,setQty]=useState(row.actual?String(row.actual.quantity):"");
 const [price,setPrice]=useState(row.actual?String(row.actual.unit_price):"");
 const [photo,setPhoto]=useState<File|null>(null);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const amount=marketAmount(qty,price),remaining=(()=>{try{return Decimal.max(new Decimal(row.line.quantity).minus(qty.replace(",",".")),0).toFixed();}catch{return row.line.quantity;}})();
 async function save(){
  setBusy(true);setMessage("");
  try{
   const form=new FormData();
   for(const [k,v] of Object.entries({restaurantId:row.restaurantId,orderDate:row.orderDate,catalogId:row.line.catalogId,row:String(row.line.row),quantity:qty,price,version:String(row.actual?.version??0)}))form.append(k,v);
   if(photo)form.append("photo",photo);
   const response=await fetch("/api/market-procurement",{method:"POST",body:form});
   if(!response.ok){setMessage(response.status===409?"Звіт вже змінено. Оновіть сторінку.":"Не вдалося зберегти. Перевірте кількість, ціну і фото до 3 МБ.");return;}
   const result=await response.json();onSave(result.actual,result.photoUrl);setPhoto(null);setMessage("Збережено");
  }catch{setMessage("Помилка з’єднання. Спробуйте ще раз.");}finally{setBusy(false);}
 }
 const complete=row.actual&&new Decimal(row.actual.quantity).gte(row.line.quantity);
 const delta=row.actual&&row.previous?new Decimal(row.actual.unit_price).minus(row.previous.price):null;
 return <article className={"rounded-xl border bg-white p-4 space-y-3 "+(complete?"border-emerald-500":row.actual?"border-amber-500":"border-line")}>
  <div><div className="text-xs text-muted">{row.line.profitCode||"Без коду"} · {row.line.supplierName}</div><h3 className="font-semibold">{row.line.name}</h3><p className="text-sm">Замовлено: {row.line.quantity} {row.line.unit}</p></div>
  <div className="rounded-lg bg-blue-50 p-2 text-sm">{row.previous?<>Минулого разу: <strong>{row.previous.price} грн/{row.line.unit}</strong> · {new Date(row.previous.date).toLocaleDateString("uk-UA",{timeZone:"Europe/Kyiv"})} · {row.previous.restaurant}</>:"Попередньої фактичної ціни ще немає"}</div>
  <div className="grid grid-cols-2 gap-3"><label className="text-sm">Куплено, {row.line.unit}<input inputMode="decimal" className={input} value={qty} onChange={e=>setQty(e.target.value)} placeholder="0"/></label><label className="text-sm">Ціна за {row.line.unit}, грн<input inputMode="decimal" className={input} value={price} onChange={e=>setPrice(e.target.value)} placeholder="0,00"/></label></div>
  <p className="font-semibold">Сума: {amount??"—"} грн</p>
  {row.actual&&<p className={"text-sm "+(complete?"text-emerald-700":"text-amber-700")}>{complete?"Куплено повністю":"Куплено частково"}{delta?<span> · Зміна ціни: {delta.gt(0)?"+":""}{delta.toFixed(2)} грн</span>:null}</p>}
  <p className="text-xs text-muted">Залишилося купити: {remaining} {row.line.unit}</p>
  {row.photoUrl&&<a className="text-sm text-blue-700 underline" href={row.photoUrl} target="_blank" rel="noreferrer">Переглянути фото чека</a>}
  <label className="block text-sm">Фото чека (необов’язково)<input type="file" accept="image/*" capture="environment" onChange={e=>setPhoto(e.target.files?.[0]??null)} className="block w-full text-xs"/></label>
  <button disabled={amount===null||busy} onClick={save} className="w-full rounded-xl bg-graphite p-3 text-white disabled:opacity-50">{busy?"Збереження…":"Зберегти покупку"}</button>
  {message&&<p role="status" className="text-sm">{message}</p>}
 </article>;
}
export function MarketForm({day,rows,supervisor}:{day:string;rows:MarketRow[];supervisor:boolean}){
 const [items,setItems]=useState(rows),[search,setSearch]=useState("");
 const restaurants=[...new Set(items.map(x=>x.restaurant))];
 const total=items.reduce((sum,r)=>sum.plus(r.actual?.amount??0),new Decimal(0)).toFixed(2);
 return <div className="space-y-4">
  <h1 className="text-xl font-bold">Л — закупівля за готівку</h1>
  {supervisor&&<Link href={"/procurement?day="+day} className="text-sm text-blue-700 underline">До всіх заявок</Link>}
  <form method="get" className="flex gap-2 items-center"><input type="date" name="day" defaultValue={day} className={input}/><button className="rounded-xl border border-line p-3">Відкрити</button></form>
  <p className="text-sm text-muted">Тільки підтверджені Вікою Л-позиції. Введіть фактичну кількість та ціну; дані не є накладною Profit.</p>
  <div className="rounded-xl bg-emerald-50 p-3">Внесено: {items.filter(r=>r.actual).length}/{items.length} · <strong>{total} грн</strong></div>
  <input value={search} onChange={e=>setSearch(e.target.value)} className={input} placeholder="Пошук товару або коду"/>
  {!items.length&&<p>На цю дату немає замовлених Л-позицій.</p>}
  {restaurants.map(name=><section key={name} className="space-y-2"><h2 className="font-semibold">{name} · {items.filter(r=>r.restaurant===name).reduce((sum,r)=>sum.plus(r.actual?.amount??0),new Decimal(0)).toFixed(2)} грн</h2>{items.filter(r=>r.restaurant===name&&[r.line.name,r.line.profitCode].some(x=>x.toLowerCase().includes(search.toLowerCase()))).map(row=>{
   const key=marketKey(row.restaurantId,row.line.catalogId,row.line.row);
   return <Card key={key} row={row} onSave={(actual,photoUrl)=>setItems(old=>old.map(x=>marketKey(x.restaurantId,x.line.catalogId,x.line.row)===key?{...x,actual,photoUrl}:x))}/>;
  })}</section>)}
 </div>;
}
