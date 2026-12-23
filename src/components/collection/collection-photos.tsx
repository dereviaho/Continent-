"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Image as ImageIcon, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { ALLOWED_TYPES, MAX_FILE_BYTES, resolveDeclaredMime, sniffMime, mimeCompatible } from "@/lib/files";

export function CollectionPhotos({canUpload,organizationId,restaurantId,reportDate,saved}:{canUpload:boolean;organizationId:string;restaurantId:string;reportDate:string;saved:boolean}){
  const {t}=useT();
  const prefix=organizationId+"/"+restaurantId+"/"+reportDate;
  const camera=useRef<HTMLInputElement>(null),gallery=useRef<HTMLInputElement>(null);
  const [files,setFiles]=useState<{name:string;url:string}[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  const refresh=useCallback(async()=>{
    if(!saved)return;
    const bucket=createBrowserSupabase().storage.from("collection-photos");
    const {data,error}=await bucket.list(prefix,{limit:100,sortBy:{column:"created_at",order:"asc"}});
    if(error)throw error;
    const names=(data??[]).filter(f=>f.id).map(f=>f.name);
    const {data:links,error:linkError}=names.length?await bucket.createSignedUrls(names.map(n=>prefix+"/"+n),600):{data:[],error:null};
    if(linkError)throw linkError;
    setFiles((links??[]).flatMap((f,i)=>f.signedUrl?[{name:names[i],url:f.signedUrl}]:[]));
  },[saved,prefix]);
  useEffect(()=>{refresh().catch(()=>setError(true));},[refresh]);
  async function upload(list:FileList|null){
    if(!list||!saved||busy||!canUpload)return;
    setBusy(true);setError(false);
    try{
      const incoming=Array.from(list);
      if(files.length+incoming.length>100)throw new Error("too many");
      const bucket=createBrowserSupabase().storage.from("collection-photos");
      for(const file of incoming){
        const mime=resolveDeclaredMime(file.name,file.type);
        if(!mime||ALLOWED_TYPES[mime].kind!=="image"||!file.size||file.size>MAX_FILE_BYTES||!mimeCompatible(mime,sniffMime(new Uint8Array(await file.slice(0,32).arrayBuffer()))))throw new Error("invalid photo");
        const path=prefix+"/"+crypto.randomUUID()+"."+ALLOWED_TYPES[mime].ext;
        const {error}=await bucket.upload(path,file,{contentType:mime,upsert:false});
        if(error)throw error;
      }
    }catch{setError(true);}
    finally{try{await refresh();}catch{setError(true);}setBusy(false);}
  }
  return <section className="rounded-xl border border-line bg-white p-3 space-y-3">
    <h2 className="font-semibold">{t("collection.photos")}</h2>
    <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={e=>{void upload(e.target.files);e.target.value="";}}/>
    <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={e=>{void upload(e.target.files);e.target.value="";}}/>
    {!saved?<p className="text-sm text-muted">{t(canUpload?"collection.saveBeforePhotos":"common.noData")}</p>:<>
      <div className="flex flex-wrap gap-2">
        {canUpload&&<Button type="button" variant="outline" disabled={busy} onClick={()=>camera.current?.click()}><Camera/>{t("staff.takePhoto")}</Button>}
        {canUpload&&<Button type="button" variant="outline" disabled={busy} onClick={()=>gallery.current?.click()}><ImageIcon/>{t("staff.fromGallery")}</Button>}
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={()=>{setError(false);refresh().catch(()=>setError(true));}}><RefreshCw/>{t("collection.photoRefresh")}</Button>
      </div>
      {busy&&<p role="status" className="text-sm">{t("upload.sending")}</p>}
      {files.length>0&&<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{files.map((file,i)=><a key={file.name} href={file.url} target="_blank" rel="noopener noreferrer" className="block rounded-lg border border-line p-2 text-center text-xs">
        {!/\.hei[cf]$/i.test(file.name)&&
          // eslint-disable-next-line @next/next/no-img-element
          <img src={file.url} alt={t("collection.photo")+" "+(i+1)} loading="lazy" className="h-24 w-full object-contain" />}
        {t("collection.photo")} {i+1}
      </a>)}</div>}
    </>}
    {error&&<p role="alert" className="text-sm text-up">{t("collection.photosError")}</p>}
  </section>;
}
