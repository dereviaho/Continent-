"use client";
import { isHouseholdLine } from "@/lib/profit-sync-validation";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Plus, Trash2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { useToast } from "@/components/toast";
import { api, ClientApiError, errorText } from "@/lib/client-api";
import { checkInvoiceMath, discountedInvoiceTotal, discountedLineTotal, hasInvoiceDiscount, type MathIssue } from "@/lib/invoice-math";
import { categoryName } from "@/lib/i18n/core";
import { cn } from "@/lib/utils";
import { manualInvoiceTotal, prepareManualLines } from "@/lib/manual-invoice";
import { countToLitres,isCountUnit,priceForExactLine } from "@/lib/invoice-volume";
import { validGrossWeight } from "@/lib/invoice-weight";
import { normalizeUnit } from "@/lib/normalize";
import { isValidUkrainianIban, normalizeSupplierIban } from "@/lib/validation/invoice";
import { codeEvidence } from "@/lib/invoice-code-evidence";
import { createProfitMatcher, profitName, searchProfit, type ProfitEntry } from "@/lib/profit-match";
import { profitAliasKey, type InvoiceProfitAlias } from "@/lib/invoice-profit-code";
import { ProductPicker, type PickerValue, type Suggestion } from "./product-picker";
import { InvoicePackagingFields } from "./invoice-packaging-fields";

export const LOW_CONF = 0.8;

export interface EditorItem {
  key: string;
  name_raw: string;
  article_number?: string;
  printedProfitCode?:string|null;
  readArticleCode?:string|null;
  supplierArticleProfitCode?:string|null;
  supplierArticleSupplierId?:string|null;
  quantity: string;
  gross_weight?: string;
  unit: string;
  unit_price: string;
  line_total: string;
  discount_amount?: string;
  discount_percent?: string;
  package_size: string;
  package_unit: string;
  vat_rate: string;
  product: PickerValue;
  suggestion?: Suggestion | null;
  chosenProfitCode?: string | null;
  savedLineProfitCode?: string | null;
  newCategoryId: string;
  conf: Partial<Record<"name" | "quantity" | "unit" | "unit_price" | "line_total" | "discount_amount" | "discount_percent" | "package_size" | "package_unit", number>>;
}

export interface EditorInitial {
  supplier: { id: string | null; name: string; edrpou: string };
  supplier_legal_type: "" | "fop" | "tov";
  supplier_iban: string;
  rejectedSupplierIban?: boolean;
  cashPurchase?: boolean;
  recipient_legal_type: "" | "fop" | "tov";
  recipient_name: string;
  recipient_edrpou: string;
  invoice_number: string;
  invoice_date: string;
  subtotal: string;
  discount_amount?: string;
  discount_percent?: string;
  vat_amount: string;
  total_amount: string;
  vat_rate: string;
  prices_include_vat: boolean;
  due_date: string;
  review_comment: string;
  items: EditorItem[];
  conf: Partial<Record<"supplier_name" | "supplier_edrpou" | "supplier_legal_type" | "supplier_iban" | "recipient_legal_type" | "recipient_name" | "recipient_edrpou" | "invoice_number" | "invoice_date" | "subtotal" | "discount_amount" | "discount_percent" | "vat_amount" | "total_amount", number>>;
}

const QUANTITY_UNITS = ["кг", "л", "шт"];

export function InvoiceEditor({ invoiceId, version, initial, mode, categories, suppliers, canMarkFix, tolerance, onCancel, profitCatalogue = [], profitAliases = [], profitAliasSupplierId = null, requirePhotoReview = false, manualDefaults, canEditWeights = false }: {
  invoiceId: string;
  version: number;
  initial: EditorInitial;
  mode: "confirm" | "edit";
  categories: { id: string; code: string | null; name: string }[];
  suppliers: { id: string; name: string; edrpou: string | null }[];
  canMarkFix: boolean;
  tolerance: number;
  onCancel?: () => void;
  profitCatalogue?: readonly ProfitEntry[];
  profitAliases?: readonly InvoiceProfitAlias[];
  profitAliasSupplierId?: string | null;
  requirePhotoReview?: boolean;
  canEditWeights?: boolean;
  manualDefaults?: { invoiceNumber: string; invoiceDate: string };
}) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [s, setS] = useState(initial);
  const householdOnly=mode==="confirm"&&s.items.length>0&&s.items.every(it=>isHouseholdLine({name_raw:it.name_raw,category_code:!it.product.product_id?categories.find(c=>c.id===it.newCategoryId)?.code:null}));
  const [fetchedAliases, setFetchedAliases] = useState<{ supplierId: string; aliases: InvoiceProfitAlias[] } | null>(null);
  useEffect(() => {
    const supplierId = s.supplier.id;
    if (mode !== "confirm" || !supplierId || supplierId === profitAliasSupplierId) return;
    let active = true;
    api<{ aliases: InvoiceProfitAlias[] }>(`/api/invoices/${invoiceId}/profit-code?supplier=${encodeURIComponent(supplierId)}`)
      .then(({ aliases }) => { if (active) setFetchedAliases({ supplierId, aliases }); })
      .catch(() => { if (active) setFetchedAliases({ supplierId, aliases: [] }); });
    return () => { active = false; };
  }, [invoiceId, mode, profitAliasSupplierId, s.supplier.id]);
  const [reviewedForm, setReviewedForm] = useState<{ form: EditorInitial; codes: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [profitSearchFor, setProfitSearchFor] = useState<string | null>(null);
  const [profitQuery, setProfitQuery] = useState("");
  const [editReason, setEditReason] = useState("");
  const [dupOf, setDupOf] = useState<string | null>(null);
  const defaultCat = categories.find((c) => c.code === "other")?.id ?? "";

  const matchProfit = useMemo(() => createProfitMatcher(profitCatalogue), [profitCatalogue]);
  const catalogueEntries = useMemo(() => new Map(profitCatalogue.map((x) => [x.code, x])), [profitCatalogue]);
  const aliasMap = useMemo(() => {
    const activeAliases = s.supplier.id && s.supplier.id === profitAliasSupplierId ? profitAliases
      : fetchedAliases?.supplierId === s.supplier.id ? fetchedAliases.aliases : [];
    return new Map(activeAliases.map((a) => [JSON.stringify([a.normalized_name, a.unit, a.pack_key]), a.profit_code]));
  }, [s.supplier.id, profitAliasSupplierId, profitAliases, fetchedAliases]);
  const profitMatches = useMemo(() => s.items.map((item) => {
    if (mode === "edit") return { auto: null, choices: matchProfit(item.name_raw, true).choices, remembered: false };
    const key = profitAliasKey(item.name_raw, item.unit, item.package_size, item.package_unit);
    const known = key ? catalogueEntries.get(aliasMap.get(key) ?? "") : undefined;
    const linked = item.product.profit_code ? catalogueEntries.get(item.product.profit_code) : undefined;
    const found = matchProfit(item.name_raw, (item.conf.name ?? 1) >= LOW_CONF);
    const article=item.article_number?.trim()===item.readArticleCode?item.readArticleCode:null;
    const matched=article&&item.supplierArticleSupplierId===s.supplier.id?item.supplierArticleProfitCode:null;
    const evidence=codeEvidence(catalogueEntries,item.printedProfitCode,article,matched);
    const auto=evidence.conflict?null:evidence.auto??known??found.auto??linked;
    const choices=[...new Map([...(auto?[auto]:[]),...evidence.choices,...found.choices].map(x=>[x.code,x])).values()];
    return { auto, choices, remembered: !!known||!!evidence.auto };
  }), [s.items, s.supplier.id, matchProfit, mode, aliasMap, catalogueEntries]);
  const profitCodes = s.items.map((it, i) => {
    if (it.chosenProfitCode !== undefined) return it.chosenProfitCode;
    if (mode === "edit") return it.savedLineProfitCode === undefined ? it.product.profit_code ?? null : it.savedLineProfitCode;
    return profitMatches[i]?.auto?.code ?? null;
  });
  const reviewedCodes = JSON.stringify(profitCodes);
  const needsReview = requirePhotoReview && (reviewedForm?.form !== s || reviewedForm.codes !== reviewedCodes);
  const calculatedTotal = discountedInvoiceTotal(s);
  const manualLines = useMemo(() => manualDefaults ? prepareManualLines(s.items) : null, [manualDefaults, s.items]);
  const manualAmounts = useMemo(() => new Map(manualLines?.map(({ index, lineTotal }) => [index, lineTotal])), [manualLines]);
  const manualMath = manualLines ? { ...s, items: manualLines.map(({ item, lineTotal }) => ({ ...item, line_total: lineTotal })) } : null;
  const manualTotal = manualMath ? manualInvoiceTotal(manualMath) : "";
  const mathIssues: MathIssue[] = checkInvoiceMath(manualMath ? { ...manualMath, total_amount: s.total_amount.trim() || manualTotal } : s, tolerance);
  const manualCash = Boolean(manualDefaults && s.cashPurchase);
  const profitResults = useMemo(() => searchProfit(profitQuery, profitCatalogue), [profitCatalogue, profitQuery]);
  const originalUnits = useMemo(() => new Map(initial.items.map(({ key, unit }) => [key, unit.trim() ? normalizeUnit(unit) : ""])), [initial.items]);
  const lineIssues = new Set(mathIssues.filter((i) => i.code === "line_total_mismatch" || i.code === "line_discount_invalid").map((i) => { const n = (i as { line: number }).line; return (manualLines?.[n - 1]?.index ?? (n - 1)) + 1; }));

  const doubt = (conf: number | undefined, value: string | null | undefined) => conf !== undefined && (conf < LOW_CONF || !value);
  const cashHiddenDetails = new Set(["supplier_edrpou", "supplier_legal_type", "supplier_iban", "recipient_legal_type", "recipient_name", "recipient_edrpou"]);
  const lowCount =
    Object.entries(s.conf).filter(([k, c]) => (!s.cashPurchase || !cashHiddenDetails.has(k)) && doubt(c, (k === "supplier_name" ? s.supplier.name : k === "supplier_edrpou" ? s.supplier.edrpou : (s as unknown as Record<string, string>)[k]))).length +
    s.items.reduce((acc, it) => acc + Object.entries(it.conf).filter(([k, c]) => doubt(c, (it as unknown as Record<string, string>)[k === "name" ? "name_raw" : k])).length, 0);

  function setItem(i: number, patch: Partial<EditorItem>) {
    setS((prev) => ({ ...prev, items: prev.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  }

  function changeInvoiceUnit(i:number,unit:string) {
    const item=s.items[i];
    const current=normalizeUnit(item.unit);
    if(canEditWeights && unit==="л" && isCountUnit(current)){
      const converted=!Number(item.discount_amount||0)&&!Number(item.discount_percent||0)
       ?countToLitres(item.quantity,item.package_size,item.package_unit,item.line_total):null;
      setItem(i,{gross_weight:"",...(converted??{unit,quantity:""})});
      return;
    }
    setItem(i,{unit,...(unit!=="кг"?{gross_weight:""}:{})});
  }

  function changeInvoiceQuantity(i:number,quantity:string) {
    const item=s.items[i];
    const converted=canEditWeights&&normalizeUnit(item.unit)==="л"&&!Number(item.discount_amount||0)&&!Number(item.discount_percent||0)
      ?priceForExactLine(quantity,item.line_total):null;
    setItem(i,{quantity,...(converted!==null?{unit_price:converted}:{})});
  }

  function chooseSupplier(name: string) {
    const found = suppliers.find((x) => x.name === name);
    setS((p) => ({ ...p, supplier: found ? { id: found.id, name: found.name, edrpou: found.edrpou ?? "" } : { ...p.supplier, id: null, name } }));
  }

  async function confirm() {
    if (needsReview) { toast(t("inv.photoReviewRequired"), "error"); return; }
    if (mode === "edit" && !editReason.trim()) {
      toast(`${t("inv.editReason")}: ${t("common.required")}`, "error");
      return;
    }
    const submissionLines = manualLines ?? s.items.map((item, index) => ({ item, index, lineTotal: item.line_total }));
    if (manualDefaults && (!submissionLines.length || submissionLines.some(({ item }) =>
      !item.name_raw.trim() || !item.quantity.trim() || !item.unit_price.trim()))) {
      toast(t("inv.manualLineRequired"), "error"); return;
    }
    if (submissionLines.some(({ item }) => !validGrossWeight(item.gross_weight, item.quantity, normalizeUnit(item.unit)))) {
      toast(t("inv.invalidGrossWeight"), "error"); return;
    }
    const iban = s.cashPurchase ? "" : normalizeSupplierIban(s.supplier_iban);
    if (iban && !isValidUkrainianIban(iban)) { toast(t("err.supplier_iban_invalid"), "error"); return; }
    if ((!s.cashPurchase || mode === "edit") && s.recipient_edrpou && !/^(?:\d{8}|\d{10})$/.test(s.recipient_edrpou)) { toast(t("err.recipient_edrpou_invalid"), "error"); return; }
    setBusy(true);
    setDupOf(null);
    try {
      await api(`/api/invoices/${invoiceId}/confirm`, {
        body: {
          version,
          cash_purchase: s.cashPurchase ?? false,
          supplier: { id: s.supplier.id, name: s.supplier.name, edrpou: s.cashPurchase ? null : s.supplier.edrpou || null },
          supplier_legal_type: s.cashPurchase ? null : s.supplier_legal_type || null,
          supplier_iban: iban || null,
          recipient_legal_type: s.recipient_legal_type || null,
          recipient_name: s.recipient_name.trim() || null,
          recipient_edrpou: s.cashPurchase && mode !== "edit" ? null : s.recipient_edrpou || null,
          invoice_number: s.invoice_number.trim() || manualDefaults?.invoiceNumber || "",
          invoice_date: s.invoice_date || manualDefaults?.invoiceDate || "",
          subtotal: s.subtotal || null,
          discount_amount: s.discount_amount || null,
          discount_percent: s.discount_percent || null,
          vat_amount: s.vat_amount || null,
          total_amount: s.total_amount.trim() || manualTotal,
          vat_rate: s.vat_rate || null,
          prices_include_vat: s.prices_include_vat,
          due_date: s.due_date || null,
          review_comment: s.review_comment || null,
          edit_reason: mode === "edit" ? editReason : null,
          items: submissionLines.map(({ item: it, index: i, lineTotal }) => ({
            name_raw: it.name_raw,
            article_number: it.article_number?.trim() || null,
            product_id: it.product.product_id,
            ...(mode === "edit" && it.savedLineProfitCode === undefined && it.chosenProfitCode === undefined ? {} : { line_profit_code: profitCodes[i] }),
            remember_profit_code: typeof it.chosenProfitCode === "string",
            new_product: it.product.product_id ? null : { name: it.name_raw, category_id: it.newCategoryId || null, unit: it.unit },
            quantity: it.quantity,
            ...(canEditWeights ? { gross_weight: normalizeUnit(it.unit) === "кг" ? it.gross_weight || null : null } : {}),
            unit: it.unit,
            unit_price: it.unit_price,
            line_total: lineTotal,
            discount_amount: it.discount_amount || null,
            discount_percent: it.discount_percent || null,
            vat_rate: it.vat_rate || null,
            package_size: it.package_size || null,
            package_unit: it.package_unit || null,
            confidence: Object.keys(it.conf).length ? it.conf : null,
          })),
        },
      });
      toast(t("inv.confirmed"));
      onCancel?.();
      router.refresh();
    } catch (e) {
      if (e instanceof ClientApiError && e.code === "duplicate_invoice") {
        setDupOf(typeof e.details === "string" ? e.details : null);
        toast(t("inv.duplicateError"), "error");
      } else if (e instanceof ClientApiError && e.code === "version_conflict") {
        toast(t("inv.versionConflict"), "error");
      } else if (e instanceof ClientApiError && e.code === "validation_error") {
        toast(t("err.validation_error"), "error");
      } else {
        toast(errorText(t, e), "error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function markFix(reason?: string) {
    setBusy(true);
    try {
      await api(`/api/invoices/${invoiceId}`, { method: "PATCH", body: { status: "needs_fix", review_comment: reason ? [reason, s.review_comment].filter(Boolean).join(": ") : s.review_comment || null } });
      router.refresh();
    } catch (e) {
      toast(errorText(t, e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {lowCount > 0 ? (
        <div className="flex items-start gap-2 rounded-xl border border-doubt-line bg-doubt px-4 py-3 text-sm text-yellow-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{t("inv.fieldsLowConfidence")}: <b>{lowCount}</b>. {t("inv.reviewHint")}</span>
        </div>
      ) : null}
      {dupOf ? (
        <div className="rounded-xl bg-up-soft px-4 py-3 text-sm text-up">
          {t("inv.duplicateError")} <Link className="underline" href={`/invoices/${dupOf}`}>{t("common.open")}</Link>
        </div>
      ) : null}

      {/* Реквізити */}
      <div className="grid gap-3 rounded-[var(--radius-card)] border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t("inv.supplier")} className="sm:col-span-2">
          <Input list="suppliers-list" value={s.supplier.name} doubt={doubt(s.conf.supplier_name, s.supplier.name)} onChange={(e) => chooseSupplier(e.target.value)} required={!manualCash} placeholder={manualCash ? t("inv.manualSupplierOptional") : undefined} />
          <datalist id="suppliers-list">{suppliers.map((x) => <option key={x.id} value={x.name}>{x.edrpou ?? ""}</option>)}</datalist>
        </Field>
        <div className="sm:col-span-2 lg:col-span-4">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant={s.cashPurchase ? "default" : "outline"} aria-pressed={Boolean(s.cashPurchase)}
              onClick={() => setS((prev) => ({ ...prev, cashPurchase: true }))}>{t("inv.cashPurchase")}</Button>
            <Button type="button" variant={!s.cashPurchase ? "default" : "outline"} aria-pressed={!s.cashPurchase}
              onClick={() => setS((prev) => ({ ...prev, cashPurchase: false }))}>{t("inv.nonCashPurchase")}</Button>
          </div>
          {s.cashPurchase ? <p className="mt-1 text-xs text-muted">{t("inv.cashPurchaseHint")}</p> : null}
        </div>
        {!s.cashPurchase ? (<>
        <Field label={t("inv.edrpou")}>
          <Input inputMode="numeric" value={s.supplier.edrpou} doubt={doubt(s.conf.supplier_edrpou, s.supplier.edrpou)}
            onChange={(e) => setS({ ...s, supplier: { ...s.supplier, edrpou: e.target.value.replace(/\D/g, "").slice(0, 10) } })} />
        </Field>
        <Field label={t("inv.supplierLegalType")}>
          <Select value={s.supplier_legal_type} onChange={(e) => setS({ ...s, supplier_legal_type: e.target.value as EditorInitial["supplier_legal_type"] })}>
            <option value="">—</option><option value="fop">{t("inv.legalFop")}</option><option value="tov">{t("inv.legalTov")}</option>
          </Select>
        </Field>
        <Field label={t("inv.supplierIbanOptional")} className="sm:col-span-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input className="min-w-0 flex-1" value={s.supplier_iban} maxLength={100} autoCapitalize="characters" autoComplete="off" spellCheck={false}
              aria-label={t("inv.supplierIbanOptional")}
              doubt={Boolean(normalizeSupplierIban(s.supplier_iban)) && (doubt(s.conf.supplier_iban, s.supplier_iban) || !isValidUkrainianIban(normalizeSupplierIban(s.supplier_iban)))}
              onChange={(e) => setS({ ...s, supplier_iban: e.target.value, rejectedSupplierIban: false, conf: { ...s.conf, supplier_iban: undefined } })} />
            {s.supplier_iban ? (
              <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => setS((prev) => ({
                ...prev, supplier_iban: "", rejectedSupplierIban: false, conf: { ...prev.conf, supplier_iban: undefined },
              }))}>{t("inv.withoutIban")}</button>
            ) : null}
          </div>
          <span className="text-xs text-muted">{t(s.rejectedSupplierIban ? "inv.ibanNotRecognized" : s.supplier_iban ? "inv.supplierIbanHint" : "inv.ibanOptionalHint")}</span>
        </Field>
        </>) : null}
        <Field label={t("inv.recipientName")} className="sm:col-span-2">
          <Input maxLength={300} value={s.recipient_name} doubt={doubt(s.conf.recipient_name, s.recipient_name)}
            onChange={(e) => setS({ ...s, recipient_name: e.target.value })} />
          {s.cashPurchase ? <span className="text-xs text-muted">{t("inv.cashRecipientHint")}</span> : null}
        </Field>
        <Field label={t("inv.recipientLegalType")}>
          <Select value={s.recipient_legal_type} onChange={(e) => setS({ ...s, recipient_legal_type: e.target.value as EditorInitial["recipient_legal_type"] })}>
            <option value="">—</option><option value="fop">{t("inv.legalFop")}</option><option value="tov">{t("inv.legalTov")}</option>
          </Select>
        </Field>
        {!s.cashPurchase || mode === "edit" ? <Field label={t("inv.recipientTaxCode")}>
          <Input inputMode="numeric" value={s.recipient_edrpou} doubt={doubt(s.conf.recipient_edrpou, s.recipient_edrpou)}
            onChange={(e) => setS({ ...s, recipient_edrpou: e.target.value.replace(/\D/g, "").slice(0, 10) })} />
        </Field> : null}
        <Field label={t("inv.number")}>
          <Input value={s.invoice_number} doubt={doubt(s.conf.invoice_number, s.invoice_number)} onChange={(e) => setS({ ...s, invoice_number: e.target.value })} required={!manualDefaults} placeholder={manualDefaults ? t("inv.manualNumberHint") : undefined} />
        </Field>
        <Field label={t("inv.date")}>
          <Input type="date" value={s.invoice_date} doubt={doubt(s.conf.invoice_date, s.invoice_date)} onChange={(e) => setS({ ...s, invoice_date: e.target.value })} required />
        </Field>
        <details className="rounded-lg border border-line p-3 sm:col-span-2" open={hasInvoiceDiscount(s) || undefined}>
          <summary className="cursor-pointer text-sm font-medium">{t("inv.documentDiscount")}</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <Field label={t("inv.discountPercent")}><Input inputMode="decimal" value={s.discount_percent ?? ""} doubt={doubt(s.conf.discount_percent, s.discount_percent)} onChange={(e) => setS({ ...s, discount_percent: e.target.value })} /></Field>
            <Field label={t("inv.discountAmount")}><Input inputMode="decimal" value={s.discount_amount ?? ""} doubt={doubt(s.conf.discount_amount, s.discount_amount)} onChange={(e) => setS({ ...s, discount_amount: e.target.value })} /></Field>
          </div>
          <p className="mt-2 text-xs text-muted">{t("inv.documentDiscountHelp")}</p>
          {calculatedTotal ? <Button type="button" variant="outline" size="sm" className="mt-2"
            onClick={() => setS({ ...s, total_amount: calculatedTotal.total, subtotal: calculatedTotal.subtotal ?? s.subtotal })}>
            {t("inv.useDiscountedTotal", { amount: calculatedTotal.total })}
          </Button> : null}
        </details>
        <Field label={t("inv.subtotal")}>
          <Input inputMode="decimal" value={s.subtotal} doubt={doubt(s.conf.subtotal, s.subtotal)} onChange={(e) => setS({ ...s, subtotal: e.target.value })} />
        </Field>
        <Field label={t("inv.vat")}>
          <Input inputMode="decimal" value={s.vat_amount} doubt={doubt(s.conf.vat_amount, s.vat_amount)} onChange={(e) => setS({ ...s, vat_amount: e.target.value })} />
        </Field>
        <Field label={t("inv.grandTotal")}>
          <Input inputMode="decimal" value={s.total_amount} placeholder={manualTotal || undefined} doubt={doubt(s.conf.total_amount, s.total_amount) || (!s.total_amount && !manualTotal)} className="font-semibold" onChange={(e) => setS({ ...s, total_amount: e.target.value })} required={!manualDefaults} />
        </Field>
        <Field label={t("inv.vatRate")}>
          <Input inputMode="decimal" value={s.vat_rate} onChange={(e) => setS({ ...s, vat_rate: e.target.value })} />
        </Field>
        <Field label={t("inv.dueDate")}>
          <Input type="date" value={s.due_date} onChange={(e) => setS({ ...s, due_date: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" className="size-4 accent-[#24272B]" checked={s.prices_include_vat} onChange={(e) => setS({ ...s, prices_include_vat: e.target.checked })} />
          {t("inv.pricesIncludeVat")}
        </label>
      </div>

      {/* Позиції */}
      <div className="rounded-[var(--radius-card)] border border-line bg-white">
        <div className="flex items-center justify-between px-4 pt-4">
          <h3 className="text-[15px] font-semibold">{t("inv.items")} · {s.items.length}</h3>
        </div>
        <ul className="divide-y divide-line">
          {s.items.map((it, i) => {
            const unit = it.unit.trim() ? normalizeUnit(it.unit) : "";
            const originalUnit = originalUnits.get(it.key);
            const units = originalUnit && !QUANTITY_UNITS.includes(originalUnit)
              ? [...QUANTITY_UNITS, originalUnit] : QUANTITY_UNITS;
            return (
            <li key={it.key} className={cn("grid grid-cols-12 gap-2 px-4 py-3", lineIssues.has(i + 1) && "bg-up-soft/50")}>
              <div className="col-span-12">
                <span className="mb-1 block text-[11px] text-muted">{i + 1}. {t("inv.itemName")}</span>
                <Input value={it.name_raw} doubt={doubt(it.conf.name, it.name_raw)} onChange={(e) => setItem(i, {
                  name_raw: e.target.value,
                  chosenProfitCode: undefined,
                  ...(mode === "confirm" && profitName(e.target.value) !== profitName(it.name_raw)
                    ? { product: { product_id: null, product_label: null, product_unit: null } } : {}),
                })} className="h-9" />
              </div>
              {/* Keep the article available even if OCR/catalogue categorization is wrong. */}
              <div className="col-span-12">
                <Field label={t("inv.articleNumber")}>
                  <Input aria-label={t("inv.articleNumber")} maxLength={100} value={it.article_number ?? ""}
                    onChange={(e) => setItem(i, { article_number: e.target.value })} className="h-9" />
                </Field>
                <p className="mt-1 text-xs text-muted">{t("inv.articleNumberHelp")}</p>
              </div>
              <div className="col-span-12 sm:col-span-6">
                <span className="mb-1 block text-[11px] text-muted">{t(canEditWeights && unit === "кг" ? "inv.netWeight" : "inv.qty")}</span>
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(5.5rem,auto)] gap-2">
                  <Input aria-label={t(canEditWeights && unit === "кг" ? "inv.netWeight" : "inv.qty")} inputMode="decimal" value={it.quantity} doubt={doubt(it.conf.quantity, it.quantity)}
                    onChange={(e) => changeInvoiceQuantity(i,e.target.value)} />
                  <Select aria-label={t("inv.unit")} value={unit} doubt={doubt(it.conf.unit, it.unit)}
                    onChange={(e) => changeInvoiceUnit(i,e.target.value)}>
                    {!unit && <option value="" disabled>—</option>}
                    {units.map((value) => <option key={value} value={value}>{value}</option>)}
                  </Select>
                </div>
                {canEditWeights&&unit==="л"&&<p className="mt-1 text-xs text-muted">{t("inv.litreCorrection")}</p>}
                {canEditWeights && unit === "кг" ? (
                  <div className="mt-2">
                    <Field label={t("inv.grossWeight")}>
                      <Input aria-label={t("inv.grossWeight")} inputMode="decimal" value={it.gross_weight ?? ""}
                        onChange={(e) => setItem(i, { gross_weight: e.target.value })} />
                    </Field>
                    <p className="mt-1 text-xs text-muted">{t("inv.netWeightHelp")}</p>
                  </div>
                ) : null}
              </div>
              <div className="col-span-12 sm:col-span-6">
                <span className="mb-1 block text-[11px] text-muted">{t("inv.linkProduct")}</span>
                <ProductPicker value={it.product} suggestion={it.suggestion} onChange={(v) => setItem(i, { product: v, chosenProfitCode: undefined })} />
                {!it.product.product_id ? (
                  <Select className="mt-1 h-8 text-xs" value={it.newCategoryId || defaultCat} onChange={(e) => setItem(i, { newCategoryId: e.target.value })} aria-label={t("inv.category")}>
                    {categories.map((c) => <option key={c.id} value={c.id}>{categoryName(t, c.code, c.name)}</option>)}
                  </Select>
                ) : null}
              </div>
              <div className="col-span-12">
                {mode==="confirm"&&it.printedProfitCode&&catalogueEntries.has(it.printedProfitCode)&&<p className="mb-1 text-xs text-muted">{t("inv.printedProfitCode",{code:it.printedProfitCode})}</p>}
                <Field label={t("prod.profitCode")}>
                  <Select
                    value={profitCodes[i] ?? ""}
                    aria-label={t("prod.profitCode")}
                    onChange={(e) => setItem(i, { chosenProfitCode: e.target.value || null })}
                  >
                    <option value="">{t("inv.profitSkip")}</option>
                    {profitCodes[i] && !profitMatches[i].choices.some((c) => c.code === profitCodes[i]) ? (
                      <option value={profitCodes[i]}>{profitCodes[i]}{catalogueEntries.get(profitCodes[i]) ? ` · ${catalogueEntries.get(profitCodes[i])?.name}` : ""}</option>
                    ) : null}
                    {profitMatches[i].choices.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
                  </Select>
                </Field>
                {it.chosenProfitCode === undefined && profitMatches[i].auto ? (
                  <p className="mt-1 text-xs text-muted">{t(profitMatches[i].remembered ? "inv.profitRemembered" : "inv.profitAuto")}</p>
                ) : null}
                <button type="button" className="mt-1 text-xs underline" onClick={() => {
                  setProfitSearchFor(profitSearchFor === it.key ? null : it.key);
                  setProfitQuery("");
                }}>{t("prod.profitSearch")}</button>
                {profitSearchFor === it.key ? (
                  <div className="mt-2">
                    <Input className="h-9" type="search" value={profitQuery} onChange={(e) => setProfitQuery(e.target.value)}
                      aria-label={t("prod.profitSearch")} placeholder={t("prod.profitSearch")} />
                    {profitResults.map((x) => (
                      <button key={x.code} type="button" className="block w-full rounded-md px-2 py-1.5 text-left text-xs hover:bg-canvas"
                        onClick={() => { setItem(i, { chosenProfitCode: x.code }); setProfitSearchFor(null); }}>
                        {x.code} · {x.name}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="col-span-6">
                <span className="mb-1 block text-[11px] text-muted">{t("inv.price")}</span>
                <Input inputMode="decimal" value={it.unit_price} doubt={doubt(it.conf.unit_price, it.unit_price)} onChange={(e) => setItem(i, { unit_price: e.target.value })} className="h-9" />
              </div>
              <div className="col-span-6">
                <span className="mb-1 block text-[11px] text-muted">{t("inv.lineTotal")}</span>
                <Input inputMode="decimal" value={it.line_total} placeholder={manualAmounts.get(i) || undefined} doubt={doubt(it.conf.line_total, it.line_total)} onChange={(e) => setItem(i, { line_total: e.target.value })} className={cn("h-9 font-medium", lineIssues.has(i + 1) && "border-up")} />
              </div>
              <details className="col-span-12 rounded-lg border border-line p-2" open={hasInvoiceDiscount(it) || undefined}>
                <summary className="cursor-pointer text-xs font-medium">{t("inv.lineDiscount")}</summary>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Field label={t("inv.discountPercent")}><Input inputMode="decimal" value={it.discount_percent ?? ""} doubt={doubt(it.conf.discount_percent, it.discount_percent)} onChange={(e) => setItem(i, { discount_percent: e.target.value })} /></Field>
                  <Field label={t("inv.discountAmount")}><Input inputMode="decimal" value={it.discount_amount ?? ""} doubt={doubt(it.conf.discount_amount, it.discount_amount)} onChange={(e) => setItem(i, { discount_amount: e.target.value })} /></Field>
                </div>
                <p className="mt-2 text-xs text-muted">{t("inv.lineDiscountHelp")}</p>
                {discountedLineTotal(it) !== null ? <Button type="button" variant="outline" size="sm" className="mt-2"
                  onClick={() => setItem(i, { line_total: discountedLineTotal(it)! })}>
                  {t("inv.useDiscountedTotal", { amount: discountedLineTotal(it)! })}
                </Button> : null}
              </details>
              <InvoicePackagingFields unit={it.unit} size={it.package_size} measurement={it.package_unit}
                sizeDoubt={doubt(it.conf.package_size, it.package_size)} measurementDoubt={doubt(it.conf.package_unit, it.package_unit)}
                onSize={(value) => setItem(i, { package_size: value })}
                onMeasurement={(value) => setItem(i, { package_unit: value })} />
              <div className="col-span-2 flex items-end justify-end sm:col-span-1">
                <button type="button" onClick={() => setS({ ...s, items: s.items.filter((_, j) => j !== i) })} className="rounded-lg p-2 text-muted hover:bg-up-soft hover:text-up" aria-label={t("inv.removeLine")}>
                  <Trash2 className="size-4" />
                </button>
              </div>
            </li>
            );
          })}
        </ul>
        <div className="p-4">
          <Button type="button" variant="outline" size="sm" onClick={() => setS({ ...s, items: [...s.items, { key: crypto.randomUUID(), name_raw: "", quantity: "", unit: "кг", unit_price: "", line_total: "", package_size: "", package_unit: "", vat_rate: "", product: { product_id: null, product_label: null, product_unit: null }, newCategoryId: defaultCat, conf: {} }] })}>
            <Plus /> {t("inv.addLine")}
          </Button>
        </div>
      </div>

      {/* Математика */}
      <div className={cn("rounded-[var(--radius-card)] border p-4 text-sm", mathIssues.length ? "border-up/30 bg-up-soft text-up" : "border-down/30 bg-down-soft text-down")}>
        {mathIssues.length === 0 ? (
          <span className="flex items-center gap-2"><CheckCircle2 className="size-4" /> {t("inv.mathOk")}</span>
        ) : (
          <div>
            <div className="mb-1 flex items-center gap-2 font-medium"><AlertTriangle className="size-4" /> {t("inv.mathIssues")}</div>
            <ul className="list-disc space-y-0.5 pl-6">
              {mathIssues.map((m, i) => <li key={i}>{t(`inv.issue.${m.code}`, m as unknown as Record<string, string>)}</li>)}
            </ul>
          </div>
        )}
      </div>

      <div className="grid gap-3 rounded-[var(--radius-card)] border border-line bg-white p-4 sm:grid-cols-2">
        <Field label={t("inv.reviewComment")}>
          <Textarea value={s.review_comment} onChange={(e) => setS({ ...s, review_comment: e.target.value })} rows={2} />
        </Field>
        {mode === "edit" ? (
          <Field label={`${t("inv.editReason")} *`}>
            <Textarea value={editReason} onChange={(e) => setEditReason(e.target.value)} rows={2} required />
          </Field>
        ) : null}
      </div>

      <div className="sticky bottom-20 z-10 flex flex-col gap-2 rounded-2xl border border-line bg-white/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:justify-end lg:bottom-4">
        {requirePhotoReview ? (
          <label className="flex items-center gap-2 text-sm sm:mr-auto">
            <input type="checkbox" checked={!needsReview} onChange={(e) => setReviewedForm(e.target.checked ? { form: s, codes: reviewedCodes } : null)} />
            <span>{t("inv.photoReviewChecked")}</span>
          </label>
        ) : null}
        {mode === "edit" && onCancel ? <Button variant="ghost" onClick={onCancel} disabled={busy}>{t("common.cancel")}</Button> : null}
        {mode === "confirm" && canMarkFix ? (
          <><Button variant="outline" onClick={() => markFix()} disabled={busy}><Wrench /> {t("inv.markNeedsFix")}</Button><Button variant="outline" onClick={() => markFix(t("inv.wrongStamp"))} disabled={busy}>{t("inv.wrongStamp")}</Button></>
        ) : null}
        {householdOnly ? <p className="text-sm text-muted">{t("err.household_invoice_not_confirmed")}</p> : null}
        <Button variant="success" size="lg" onClick={confirm} disabled={busy || !s.items.length || needsReview || householdOnly}>
          {busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
          {busy ? t("inv.confirming") : mode === "edit" ? t("inv.saveChanges") : t("inv.confirm")}
        </Button>
      </div>
    </div>
  );
}
