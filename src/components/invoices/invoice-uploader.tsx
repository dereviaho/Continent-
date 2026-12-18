"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { ArrowLeftRight, Camera, FileUp, Image as ImageIcon, Loader2, PencilLine, Trash2, Upload, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { useToast } from "@/components/toast";
import { api, errorText, newIdempotencyKey } from "@/lib/client-api";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { MAX_FILES, MAX_FILE_BYTES, resolveDeclaredMime } from "@/lib/files";
import { CameraCapture } from "./camera-capture";

const Transfers = dynamic(() => import("./transfers").then((module) => module.Transfers));

export function InvoiceUploader({ restaurants, compact, recognitionAvailable, transfer }: { transfer?: { id: string; month: string }; restaurants: { id: string; name: string }[]; compact?: boolean; recognitionAvailable: boolean }) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(!compact);
  const [files, setFiles] = useState<File[]>([]);
  const [restaurantId, setRestaurantId] = useState(restaurants.length === 1 ? restaurants[0].id : "");
  const [busy, setBusy] = useState(false);
  const [showTransfers, setShowTransfers] = useState(Boolean(transfer));
  const [camera, setCamera] = useState(false);
  const [previews, setPreviews] = useState<string[]>([]);
  const keyRef = useRef(newIdempotencyKey());
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const urls = files.map((f) => (f.type.startsWith("image/") && !/heic|heif/i.test(f.type) ? URL.createObjectURL(f) : ""));
    setPreviews(urls);
    return () => urls.forEach((u) => u && URL.revokeObjectURL(u));
  }, [files]);

  function addFiles(list: FileList | File[] | null) {
    if (!list) return;
    const incoming = Array.from(list);
    for (const f of incoming) {
      if (!resolveDeclaredMime(f.name, f.type)) return toast(`${t("upload.badType")}: ${f.name}`, "error");
      if (f.size > MAX_FILE_BYTES) return toast(`${t("upload.tooLarge")}: ${f.name}`, "error");
    }
    const next = [...files, ...incoming];
    if (next.length > MAX_FILES) return toast(t("upload.tooMany"), "error");
    setFiles(next);
    setOpen(true);
  }

  async function submit() {
    if (!restaurantId) return toast(t("upload.restaurant"), "error");
    setBusy(true);
    try {
      const meta = files.map((f) => ({ name: f.name, size: f.size, type: f.type || undefined }));
      const res = await api<{ invoice_id: string; uploads: { path: string; token: string; mime: string }[] }>("/api/invoices", {
        body: { restaurant_id: restaurantId, idempotency_key: keyRef.current, files: meta },
      });
      const supabase = createBrowserSupabase();
      for (const [i, u] of res.uploads.entries()) {
        const { error } = await supabase.storage.from("invoices").uploadToSignedUrl(u.path, u.token, files[i], { contentType: u.mime, upsert: false });
        if (error) throw new Error(error.message);
      }
      const fin = await api<{ duplicate_file?: boolean; status?: string }>(`/api/invoices/${res.invoice_id}/finalize`, { body: {} });
      if (fin.duplicate_file) toast(t("upload.duplicateFile"), "error");
      else toast(t(fin.status === "pending_review" ? "upload.manualDraftSaved" : "upload.done"));
      keyRef.current = newIdempotencyKey();
      setFiles([]);
      router.push(`/invoices/${res.invoice_id}`);
    } catch (e) {
      toast(e instanceof Error && !(e as { code?: string }).code ? `${t("common.error")}: ${e.message}` : errorText(t, e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function manual() {
    if (!restaurantId) return toast(t("upload.restaurant"), "error");
    setBusy(true);
    try {
      const res = await api<{ invoice_id: string }>("/api/invoices/manual", { body: { restaurant_id: restaurantId, idempotency_key: newIdempotencyKey() } });
      router.push(`/invoices/${res.invoice_id}`);
    } catch (e) {
      toast(errorText(t, e), "error");
      setBusy(false);
    }
  }

  return (
    <div>
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      <input ref={galleryInput} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      <input ref={fileInput} type="file" accept=".pdf,.xlsx,.xls,.jpg,.jpeg,.png,.heic,.heif,.webp,application/pdf,image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />

      {!open ? (
        <Button size="xl" className="w-full" onClick={() => setOpen(true)}>
          <Upload className="!size-6" /> {t("staff.upload")}
        </Button>
      ) : (
        <div className="rounded-2xl border border-line bg-white p-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <ChooserButton icon={<Camera className="size-6" />} label={t("staff.takePhoto")} onClick={() => setCamera(true)} />
            <ChooserButton icon={<ImageIcon className="size-6" />} label={t("staff.fromGallery")} onClick={() => galleryInput.current?.click()} />
            <ChooserButton icon={<PencilLine className="size-6" />} label={t("upload.manual")} onClick={manual} disabled={busy || !restaurantId} />
            <ChooserButton icon={<ArrowLeftRight className="size-6" />} label={t("transfer.title")} onClick={() => setShowTransfers(!showTransfers)} expanded={showTransfers} />
          </div>
          <p className="mt-3 text-xs text-muted">{t("upload.hint")}</p>

          {files.length > 0 ? (
            <div className="mt-4 space-y-3">
              <div className="text-sm font-medium">{t("upload.pages")} · {files.length}</div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {files.map((f, i) => (
                  <div key={i} className="relative aspect-[3/4] overflow-hidden rounded-xl border border-line bg-canvas">
                    {previews[i] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={previews[i]} alt={f.name} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-1 p-2 text-center text-[11px] text-muted"><FileText className="size-6" /><span className="line-clamp-3 break-all">{f.name}</span></div>
                    )}
                    <span className="absolute left-1.5 top-1.5 rounded-md bg-graphite/80 px-1.5 text-[11px] text-white">{i + 1}</span>
                    <button onClick={() => setFiles(files.filter((_, j) => j !== i))} className="absolute right-1.5 top-1.5 rounded-md bg-white/90 p-1 text-up" aria-label={t("common.delete")}>
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {restaurants.length > 1 ? (
            <Field label={t("upload.restaurant")} className="mt-4">
              <Select value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)}>
                <option value="">—</option>
                {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            </Field>
          ) : null}

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <Button size="lg" className="flex-1" disabled={!files.length || busy || !restaurantId} onClick={submit}>
              {busy ? <Loader2 className="animate-spin" /> : <Upload />}
              {busy ? t("upload.sending") : t(recognitionAvailable ? "upload.send" : "upload.savePhoto")}
            </Button>
            <Button size="lg" variant="ghost" disabled={busy} onClick={() => fileInput.current?.click()}>
              <FileUp /> {t("staff.uploadFile")}
            </Button>
          </div>
        </div>
      )}

      {showTransfers && <Transfers onClose={() => setShowTransfers(false)} focusTransfer={transfer} />}

      {camera ? (
        <CameraCapture
          onClose={() => setCamera(false)}
          onFallback={() => { setCamera(false); cameraInput.current?.click(); }}
          onDone={(shots) => { setCamera(false); addFiles(shots); }}
        />
      ) : null}
    </div>
  );
}

function ChooserButton({ icon, label, onClick, disabled, expanded }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean; expanded?: boolean }) {
  return (
    <button type="button" disabled={disabled} aria-expanded={expanded} onClick={onClick} className="disabled:opacity-50 flex flex-col items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-2 py-4 text-center text-xs font-medium transition hover:border-graphite/30 hover:bg-white">
      {icon}
      {label}
    </button>
  );
}
