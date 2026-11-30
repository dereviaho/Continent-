"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { useToast } from "@/components/toast";
import { api, errorText } from "@/lib/client-api";

export interface FieldDef {
  name: string;
  label: string;
  type?: "text" | "number" | "email" | "textarea" | "select" | "checkbox";
  required?: boolean;
  options?: { value: string; label: string }[];
  placeholder?: string;
  inputMode?: "numeric" | "decimal" | "text" | "email" | "tel";
  span?: 1 | 2;
}

/** Універсальна форма в діалозі для довідників (створення / редагування). */
export function FormDialog({ trigger, title, fields, initial, url, method = "POST", transform, onDone }: {
  trigger: React.ReactNode;
  title: string;
  fields: FieldDef[];
  initial?: Record<string, unknown>;
  url: string;
  method?: "POST" | "PATCH";
  transform?: (v: Record<string, unknown>) => Record<string, unknown>;
  onDone?: (res: unknown) => void;
}) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const values: Record<string, unknown> = {};
    for (const f of fields) {
      if (f.type === "checkbox") values[f.name] = fd.get(f.name) === "on";
      else {
        const v = String(fd.get(f.name) ?? "").trim();
        values[f.name] = f.type === "number" ? (v === "" ? undefined : Number(v.replace(",", "."))) : v === "" ? null : v;
      }
    }
    setBusy(true);
    try {
      const res = await api(url, { method, body: transform ? transform(values) : values });
      toast(t("common.saved"));
      setOpen(false);
      onDone?.(res);
      router.refresh();
    } catch (err) {
      toast(errorText(t, err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={title}>
        <form onSubmit={submit} className="grid grid-cols-2 gap-3">
          {fields.map((f) => {
            const dv = initial?.[f.name];
            const cls = f.span === 1 ? "col-span-2 sm:col-span-1" : "col-span-2";
            if (f.type === "checkbox") {
              return (
                <label key={f.name} className={`${cls} flex items-center gap-2 text-sm`}>
                  <input type="checkbox" name={f.name} defaultChecked={Boolean(dv)} className="size-4 accent-[#24272B]" /> {f.label}
                </label>
              );
            }
            return (
              <Field key={f.name} label={`${f.label}${f.required ? " *" : ""}`} className={cls}>
                {f.type === "textarea" ? (
                  <Textarea name={f.name} defaultValue={(dv as string) ?? ""} required={f.required} rows={3} />
                ) : f.type === "select" ? (
                  <Select name={f.name} defaultValue={(dv as string) ?? ""} required={f.required}>
                    {!f.required ? <option value="">—</option> : null}
                    {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                ) : (
                  <Input name={f.name} type={f.type === "number" ? "text" : f.type ?? "text"} inputMode={f.inputMode ?? (f.type === "number" ? "decimal" : undefined)}
                    defaultValue={dv === null || dv === undefined ? "" : String(dv)} required={f.required} placeholder={f.placeholder} />
                )}
              </Field>
            );
          })}
          <div className="col-span-2 mt-2 flex justify-end gap-2">
            <DialogClose asChild><Button type="button" variant="ghost">{t("common.cancel")}</Button></DialogClose>
            <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null}{t("common.save")}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Кнопка-перемикач (архівування тощо). */
export function ToggleButton({ url, body, label, variant = "ghost" }: { url: string; body: Record<string, unknown>; label: string; variant?: "ghost" | "outline" | "danger" }) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button size="sm" variant={variant} disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        await api(url, { method: "PATCH", body });
        router.refresh();
      } catch (e) {
        toast(errorText(t, e), "error");
      } finally {
        setBusy(false);
      }
    }}>{label}</Button>
  );
}
