"use client";
import { useEffect, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronsUpDown, Plus, Search, Sparkles, Link2 } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

export interface PickerValue {
  product_id: string | null;
  product_label: string | null;
  product_unit: string | null;
  profit_code?: string | null;
}

export interface Suggestion {
  source: "alias" | "exact" | "ai" | null;
  confidence: number;
  reason?: string;
  candidates: { id: string; name: string; unit: string; profit_code?: string | null }[];
  product_id: string | null;
}

export function ProductPicker({ value, suggestion, onChange, disabled }: {
  value: PickerValue;
  suggestion?: Suggestion | null;
  onChange: (v: PickerValue) => void;
  disabled?: boolean;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<{ id: string; name: string; base_unit: string; profit_code: string | null }[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/products/search?q=${encodeURIComponent(q)}`).then((r) => r.json()).catch(() => ({ items: [] }));
      setItems(res.items ?? []);
    }, 200);
  }, [q, open]);

  const isSuggested = value.product_id && suggestion?.product_id === value.product_id;
  const doubtful = isSuggested && suggestion?.source === "ai";
  const otherCandidates = (suggestion?.candidates ?? []).filter((c) => c.id !== value.product_id).slice(0, 3);

  return (
    <div className="space-y-1">
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild disabled={disabled}>
          <button type="button" className={cn("flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-line bg-white px-2.5 text-left text-sm", doubtful && "border-doubt-line bg-doubt", !value.product_id && "border-dashed")}>
            <span className="flex min-w-0 items-center gap-1.5">
              {value.product_id ? (
                suggestion?.source === "alias" && isSuggested ? <Link2 className="size-3.5 shrink-0 text-down" /> : doubtful ? <Sparkles className="size-3.5 shrink-0 text-yellow-700" /> : <Check className="size-3.5 shrink-0 text-down" />
              ) : <Plus className="size-3.5 shrink-0 text-muted" />}
              <span className="truncate">{value.product_id ? `${value.product_label} (${value.product_unit})` : t("inv.newProduct")}</span>
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-muted" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="start" sideOffset={4} className="z-50 w-[min(92vw,360px)] rounded-xl border border-line bg-white p-2 shadow-lg">
            <div className="flex items-center gap-2 rounded-lg border border-line px-2">
              <Search className="size-4 text-muted" />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("common.search")} className="h-9 w-full bg-transparent text-sm outline-none" />
            </div>
            <ul className="mt-2 max-h-64 overflow-y-auto">
              <li>
                <button type="button" onClick={() => { onChange({ product_id: null, product_label: null, product_unit: null }); setOpen(false); }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-canvas">
                  <Plus className="size-4" /> {t("inv.newProduct")}
                </button>
              </li>
              {items.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => { onChange({ product_id: p.id, product_label: p.name, product_unit: p.base_unit, profit_code: p.profit_code }); setOpen(false); }}
                    className={cn("flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-canvas", p.id === value.product_id && "bg-canvas font-medium")}>
                    <span className="truncate">{p.name}</span>
                    <span className="text-xs text-muted">{p.base_unit}{p.profit_code ? " · " + p.profit_code : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {value.product_id ? (
        <p className="break-all text-[11px] text-muted">
          {value.profit_code ? t("prod.profitCode") + ": " + value.profit_code : t("prod.noProfitCode")}
        </p>
      ) : null}
      {isSuggested && suggestion?.source ? (
        <p className={cn("text-[11px]", doubtful ? "text-yellow-800" : "text-down")}>
          {suggestion.source === "ai" ? `${t("inv.aiSuggest")} · ${Math.round(suggestion.confidence * 100)}%` : t("inv.aliasMatch")}
        </p>
      ) : null}
      {!value.product_id && otherCandidates.length ? (
        <div className="flex flex-wrap gap-1">
          <span className="text-[11px] text-muted">{t("inv.maybe")}:</span>
          {otherCandidates.map((c) => (
            <button type="button" key={c.id} onClick={() => onChange({ product_id: c.id, product_label: c.name, product_unit: c.unit, profit_code: c.profit_code })}
              className="rounded-md bg-canvas px-1.5 py-0.5 text-[11px] hover:bg-line">{c.name} ({c.unit})</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
