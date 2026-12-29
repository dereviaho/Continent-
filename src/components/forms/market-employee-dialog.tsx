"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
import {Dialog,DialogContent} from "@/components/ui/dialog";
export function MarketEmployeeDialog(){
 const [open,setOpen]=useState(false),[name,setName]=useState(""),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const router=useRouter();
 function close(){setOpen(false);setName("");setEmail("");setPassword("");setError("");router.refresh();}
 async function create(e:React.FormEvent){
  e.preventDefault();setBusy(true);setError("");
  try{const res=await fetch("/api/employees/market",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,email})});if(!res.ok)throw new Error();setPassword((await res.json()).password);}catch{setError("Не вдалося створити доступ. Перевірте email.");}finally{setBusy(false);}
 }
 return <><button className="rounded-xl border border-line px-3 py-2 text-sm" onClick={()=>setOpen(true)}>Додати закупівельника Л</button>
 <Dialog open={open} onOpenChange={v=>{if(!v&&!busy)close();}}><DialogContent title="Закупівельник ринку" description="Доступ тільки до Л-заявок усіх ресторанів.">
 {password?<div className="space-y-3"><p>Передайте пароль співробітнику особисто:</p><input value={password} readOnly className="w-full border rounded p-2" autoComplete="off"/><button onClick={()=>navigator.clipboard.writeText(password)} className="rounded border p-2">Копіювати</button><button onClick={close} className="ml-2 rounded border p-2">Готово</button></div>:<form onSubmit={create} className="space-y-3">
 <label className="block text-sm">Ім’я<input required value={name} onChange={e=>setName(e.target.value)} className="block w-full rounded border p-2"/></label>
 <label className="block text-sm">Email<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} className="block w-full rounded border p-2"/></label>
 {error&&<p role="alert">{error}</p>}<button disabled={busy} className="rounded-xl bg-graphite text-white px-4 py-2">Створити доступ</button></form>}
 </DialogContent></Dialog></>;
}
