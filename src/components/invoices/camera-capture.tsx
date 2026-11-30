"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, Check, RotateCcw, X } from "lucide-react";
import { useT } from "@/lib/i18n/client";

/** Зйомка накладної всередині застосунку (кілька сторінок поспіль). */
export function CameraCapture({ onDone, onClose, onFallback }: { onDone: (files: File[]) => void; onClose: () => void; onFallback: () => void }) {
  const { t } = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [shots, setShots] = useState<File[]>([]);
  const [error, setError] = useState(false);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no media");
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1920 } },
          audio: false,
        });
        if (cancelled) return stream.getTracks().forEach((tr) => tr.stop());
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setError(true);
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `page-${shots.length + 1}.jpg`, { type: "image/jpeg" });
      setShots((s) => [...s, file]);
      setFlash(true);
      setTimeout(() => setFlash(false), 150);
    }, "image/jpeg", 0.92);
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white safe-top safe-bottom">
      <div className="flex items-center justify-between px-4 py-3">
        <button onClick={onClose} className="rounded-full p-2 hover:bg-white/10" aria-label={t("common.close")}><X className="size-6" /></button>
        <span className="text-sm">{t("upload.cameraTitle")} · {shots.length}</span>
        <span className="w-10" />
      </div>
      <div className="relative flex-1 overflow-hidden">
        {error ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center text-sm">
            <p>{t("upload.cameraError")}</p>
            <button onClick={onFallback} className="rounded-xl bg-white px-4 py-2 text-graphite">{t("staff.takePhoto")}</button>
          </div>
        ) : (
          <video ref={videoRef} playsInline muted className="h-full w-full object-contain" />
        )}
        {flash ? <div className="absolute inset-0 bg-white/70" /> : null}
      </div>
      <div className="flex items-center justify-between gap-4 px-6 py-5">
        <button onClick={() => setShots((s) => s.slice(0, -1))} disabled={!shots.length} className="flex size-12 items-center justify-center rounded-full bg-white/10 disabled:opacity-30" aria-label="Undo">
          <RotateCcw className="size-5" />
        </button>
        <button onClick={capture} disabled={error} className="flex size-20 items-center justify-center rounded-full border-4 border-white bg-white/20 active:scale-95" aria-label={t("upload.capture")}>
          <Camera className="size-8" />
        </button>
        <button onClick={() => onDone(shots)} disabled={!shots.length} className="flex size-12 items-center justify-center rounded-full bg-down disabled:opacity-30" aria-label="Done">
          <Check className="size-6" />
        </button>
      </div>
    </div>
  );
}
