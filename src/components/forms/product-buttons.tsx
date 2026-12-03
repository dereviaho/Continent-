"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { GitMerge, Loader2, Pencil, Plus, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { useToast } from "@/components/toast";
import { api, errorText } from "@/lib/client-api";
import { categoryName } from "@/lib/i18n/core";
import { FormDialog, ToggleButton } from "./simple-form";

type Cat = { id: string; code: string | null; name: string };
const UNITS = ["кг", "г", "л", "мл", "шт", "уп", "ящ", "пл", "бан", "пач"];

function productFields(t: (k: string) => string, cats: Cat[]) {
  return [
    { name: "name", label: t("common.name"), required: true },
    { name: "category_id", label: t("inv.category"), type: "select" as const, options: cats.map((c) => ({ value: c.id, label: categoryName(t, c.code, c.name) })), span: 1 as const },
    { name: "base_unit", label: t("prod.unit"), type: "select" as const, required: true, options: UNITS.map((u) => ({ value: u, label: u })), span: 1 as const },
    { name: "package_size", label: t("prod.packageSize"), type: "number" as const, span: 1 as const },
    { name: "package_unit", label: t("inv.unit"), span: 1 as const },
    { name: "profit_code", label: t("prod.profitCode") },
    { name: "attributes", label: t("prod.attributes"), type: "textarea" as const },
  ];
}

export function ProductCreate({ cats }: { cats: Cat[] }) {
  const { t } = useT();
  return <FormDialog trigger={<Button><Plus /> {t("prod.add")}</Button>} title={t("prod.add")} url="/api/products" fields={productFields(t, cats)} initial={{ base_unit: "кг" }} />;
}

export function ProductEdit({ p, cats }: { p: Record<string, unknown> & { id: string; is_archived: boolean }; cats: Cat[] }) {
  const { t } = useT();
  return (
    <div className="flex gap-2">
      <FormDialog trigger={<Button variant="outline"><Pencil /> {t("common.edit")}</Button>} title={t("common.edit")} url={`/api/products/${p.id}`} method="PATCH" initial={p} fields={productFields(t, cats)} />
      <ToggleButton variant="outline" url={`/api/products/${p.id}`} body={{ is_archived: !p.is_archived }} label={p.is_archived ? t("common.restore") : t("common.archive")} />
    </div>
  );
}

/** Пара-кандидат на обʼєднання: рішення приймає співробітник. */
export function MergePair({ a, b, aiEnabled }: { a: { id: string; name: string }; b: { id: string; name: string }; aiEnabled: boolean }) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [ai, setAi] = useState<{ same: boolean; confidence: number; reason: string } | null>(null);
  if (hidden) return null;
  async function merge(source: string, target: string, targetName: string) {
    if (!confirm(t("prod.mergeInto", { name: targetName }) + "?")) return;
    setBusy(true);
    try {
      await api("/api/products/merge", { body: { source_id: source, target_id: target } });
      toast(t("common.saved"));
      router.refresh();
    } catch (e) {
      toast(errorText(t, e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {ai ? <span className={`text-xs ${ai.same ? "text-down" : "text-up"}`} title={ai.reason}>{t("prod.aiCheck")}: {ai.same ? "=" : "≠"} {Math.round(ai.confidence * 100)}% · {ai.reason}</span> : null}
      {aiEnabled && !ai ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={async () => {
          setBusy(true);
          try { setAi(await api("/api/products/merge-check", { body: { a_id: a.id, b_id: b.id } })); } catch (e) { toast(errorText(t, e), "error"); } finally { setBusy(false); }
        }}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />} {t("prod.aiCheck")}</Button>
      ) : null}
      <Button size="sm" variant="outline" disabled={busy} onClick={() => merge(b.id, a.id, a.name)}><GitMerge /> → {a.name}</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => merge(a.id, b.id, b.name)}><GitMerge /> → {b.name}</Button>
      <Button size="sm" variant="ghost" onClick={() => setHidden(true)}><X /> {t("prod.notSame")}</Button>
    </div>
  );
}

export function CategoryCreate() {
  const { t } = useT();
  return <FormDialog trigger={<Button variant="outline"><Plus /> {t("prod.addCategory")}</Button>} title={t("prod.addCategory")} url="/api/categories"
    fields={[{ name: "name", label: t("common.name"), required: true }, { name: "sort_order", label: "#", type: "number" }]} />;
}

export function CategoryEdit({ c }: { c: Cat & { sort_order: number; is_archived: boolean } }) {
  const { t } = useT();
  return (
    <div className="flex justify-end gap-1">
      <FormDialog trigger={<Button size="sm" variant="ghost"><Pencil /></Button>} title={t("common.edit")} url={`/api/categories/${c.id}`} method="PATCH"
        initial={{ name: categoryName(t, c.code, c.name), sort_order: c.sort_order }} fields={[{ name: "name", label: t("common.name"), required: true }, { name: "sort_order", label: "#", type: "number" }]} />
      {c.code !== "other" ? <ToggleButton url={`/api/categories/${c.id}`} body={{ is_archived: !c.is_archived }} label={c.is_archived ? t("common.restore") : t("common.archive")} /> : null}
    </div>
  );
}
