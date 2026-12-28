import { ProfitSyncStatus } from "@/components/invoices/profit-sync-status";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, Download, FileText, Loader2, Sparkles } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Money, PaymentBadge, PriceDelta, StatusBadge } from "@/components/common";
import { InvoiceEditor, type EditorInitial, type EditorItem } from "@/components/invoices/invoice-editor";
import { ConfirmedEditToggle, DeleteInvoiceButton, RecognitionPoller, RetryButton } from "@/components/invoices/invoice-client";
import { ConfirmedProfitCode } from "@/components/invoices/confirmed-profit-code";
import { readPrintedCode,verifiedSupplierArticles } from "@/lib/invoice-code-evidence";
import { invoiceLineProfitCode } from "@/lib/invoice-profit-code";
import { readInvoiceProfitAliases } from "@/lib/invoice-profit-aliases.server";
import { PaymentsPanel } from "@/components/invoices/payments-panel";
import type { Extraction } from "@/lib/ai/schema";
import type { LineSuggestion } from "@/lib/ai/matching";
import { formatMoney, formatNumber } from "@/lib/money";
import { editorNumericFields } from "@/lib/invoice-editor-values";
import { env, isAiConfigured } from "@/lib/env";
import type { ProfitEntry } from "@/lib/profit-match";
import { formatDate, formatDateTime } from "@/lib/utils";

import { isManualInvoice, manualInvoiceDefaults } from "@/lib/manual-invoice";
import { normalizeSupplierIban, recognizedSupplierIban } from "@/lib/validation/invoice";

type Recognition = { extraction?: Extraction; matches?: LineSuggestion[]; demo?: boolean; manual?: boolean; supplier_id?: string | null } | null;

interface ItemRow {
  id: string; profit_code: string | null; profit_code_set: boolean; line_no: number; name_raw: string; article_number: string | null; product_id: string | null; quantity: string | number; gross_weight: string | number | null; unit: string; unit_price: string | number;
  discount_amount: number | null; discount_percent: number | null; line_total: string | number; vat_rate: string | number | null; package_size: string | number | null; package_unit: string | null; products: { name: string; base_unit: string; profit_code: string | null } | null;
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const session = await requireSession();
  const { t, locale } = await getT();
  const supabase = await createClient();

  const { data: inv } = await supabase
    .from("invoices")
    .select("*, restaurants(name), suppliers(id, name, edrpou), uploader:users!invoices_uploaded_by_fkey(full_name), confirmer:users!invoices_confirmed_by_fkey(full_name)")
    .eq("id", id)
    .maybeSingle();
  if (!inv) notFound();

  const canRetryRecognition = isAiConfigured() || env.demoMode;
  const orgWide = can(session.role, "viewFinance");
  const [{ data: files }, { data: items }, { data: alerts }, { data: categories }, { data: suppliers }, { data: settings }, payments, { data: revisions }] = await Promise.all([
    supabase.from("invoice_files").select("id, original_name, mime_type, size_bytes, page_no").eq("invoice_id", id).order("page_no"),
    supabase.from("invoice_items").select("id, line_no, name_raw, article_number, product_id, quantity, gross_weight, unit, unit_price, line_total, discount_amount, discount_percent, vat_rate, package_size, package_unit, profit_code, profit_code_set, products(name, base_unit, profit_code)").eq("invoice_id", id).order("line_no"),
    supabase.from("price_alerts").select("id, invoice_item_id, previous_price, new_price, diff, diff_pct, direction, previous_date, previous_invoice_id, unit, products(name)").eq("invoice_id", id),
    supabase.from("product_categories").select("id, code, name").eq("is_archived", false).order("sort_order"),
    supabase.from("suppliers").select("id, name, edrpou").eq("is_archived", false).order("name").limit(2000),
    supabase.from("settings").select("key, value").in("key", ["math_tolerance"]),
    orgWide ? supabase.from("payments").select("id, amount, paid_at, method, comment").eq("invoice_id", id).order("paid_at") : Promise.resolve({ data: [] }),
    supabase.from("invoice_revisions").select("id, revision, reason, created_at, changed_by, users(full_name)").eq("invoice_id", id).order("revision", { ascending: false }),
  ]);
  const tolerance = Number(settings?.find((s) => s.key === "math_tolerance")?.value ?? 0.05) || 0.05;
  const rec = inv.recognition as Recognition;
  const supplier = inv.suppliers as { id: string; name: string; edrpou: string | null } | null;
  const restaurant = (inv.restaurants as { name: string } | null)?.name ?? "—";
  const itemRows = (items ?? []) as unknown as ItemRow[];
  const cats = categories ?? [];
  const sups = suppliers ?? [];
  const otherCat = cats.find((c) => c.code === "other")?.id ?? "";

  const status = inv.status as string;
  const profitSyncConfigured=Boolean(process.env.PROFIT_DATABASE_CONFIG);
  const profitSyncJob=profitSyncConfigured&&status==="confirmed" ? (await supabase.from("profit_sync_jobs").select("status,reason,destination_voucher_id,write_started").eq("invoice_id",id).maybeSingle()).data : null;
  const canApproveProfit=session.role==="accountant" && session.id===process.env.PROFIT_REVIEW_USER_ID;
  const reviewable = ["pending_review", "needs_fix", "recognition_error", "uploaded"].includes(status) && status !== "recognizing";

  const profitCatalogue: ProfitEntry[] = [];
  if (reviewable || status === "confirmed") {
    // Fetch the complete reference catalogue in bounded chunks.
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabase.from("profit_catalogue").select("code,name")
        .eq("organization_id", session.organizationId).order("code").range(offset, offset + 499);
      if (error) { profitCatalogue.length = 0; break; }
      profitCatalogue.push(...data);
      if (data.length < 500) break;
    }
  }

  // Load choices only for a known supplier and this authorized restaurant.
  const profitAliasSupplierId = reviewable ? (rec?.supplier_id ?? inv.supplier_id ?? null) : null;
  const profitAliases = profitAliasSupplierId
    ? (await readInvoiceProfitAliases(supabase, session.organizationId, inv.restaurant_id, profitAliasSupplierId)).rows : [];

  // A supplier's article is evidence only when it maps to one explicitly confirmed
  // Profit code in the authorized restaurant. Never assume generic SKU = Profit.
  const articles=[...new Set((reviewable?rec?.extraction?.items??[]:[]).flatMap(it=>{const code=readPrintedCode(it.article_number);return code?[code]:[];}))];
  const articleRows:{article_number:string|null;profit_code:string|null;profit_code_set:boolean}[]=[];
  let articlesFailed=false;
  if(profitAliasSupplierId&&articles.length){
    for(let i=0;i<articles.length;i+=40){
      for(let offset=0;;offset+=500){
        const {data,error}=await supabase.from("invoice_items").select("article_number,profit_code,profit_code_set,invoices!inner(supplier_id,restaurant_id,status)")
          .eq("organization_id",session.organizationId).eq("invoices.restaurant_id",inv.restaurant_id).eq("invoices.supplier_id",profitAliasSupplierId)
          .eq("invoices.status","confirmed").in("article_number",articles.slice(i,i+40)).order("id").range(offset,offset+499);
        if(error){articlesFailed=true;break;}
        articleRows.push(...(data??[]));
        if((data??[]).length<500)break;
      }
    }
  }
  const verifiedArticles=verifiedSupplierArticles(articlesFailed?[]:articleRows,profitCatalogue);

  // Resolve current catalogue codes, not OCR-generated codes or stale snapshots.
  const candidateIds = [...new Set((reviewable ? (rec?.matches ?? []) : []).flatMap((m) => [
    ...m.candidates.map((c) => c.id), ...(m.product_id ? [m.product_id] : []),
  ]))];
  const currentProducts = new Map<string, { name: string; base_unit: string; profit_code: string | null }>();
  // Bound the size of each PostgREST query (ids are passed in its URL).
  for (let i = 0; i < candidateIds.length; i += 100) {
    const { data } = await supabase.from("products").select("id, name, base_unit, profit_code")
      .eq("is_archived", false).in("id", candidateIds.slice(i, i + 100));
    for (const p of data ?? []) currentProducts.set(p.id, p);
  }

  // Початкові дані редактора
  const legalType = (s: unknown): "" | "fop" | "tov" => s === "fop" || s === "tov" ? s : "";
  const legalLabel = (s: unknown) => s === "fop" ? t("inv.legalFop") : s === "tov" ? t("inv.legalTov") : "";
  const manualEntry = isManualInvoice(rec, Boolean(files?.length));
  const manualDefaults = manualEntry ? manualInvoiceDefaults(id, inv.created_at) : undefined;
  const fromRecognition = (): EditorInitial => {
    const x = rec?.extraction;
    const matches = rec?.matches ?? [];
    const iban = recognizedSupplierIban(x?.supplier_iban?.value);
    const v = (f?: { value: string | null }) => f?.value ?? "";
    const c = (f?: { confidence: number }) => (f ? f.confidence : undefined);
    const editorItems: EditorItem[] = (x?.items ?? []).map((it, i) => {
      const m = matches.find((mm) => mm.line === i + 1);
      // Only supplier aliases and exact product matches can carry a linked code automatically.
      const auto = m?.product_id && (m.source === "alias" || m.source === "exact") ? m : null;
      const current = auto?.product_id ? currentProducts.get(auto.product_id) : undefined;
      const candidates = (m?.candidates ?? []).flatMap((c) => {
        const p = currentProducts.get(c.id);
        return p ? [{ id: c.id, name: p.name, unit: p.base_unit, profit_code: p.profit_code }] : [];
      });
      return {
        key: `r${i}`,
        article_number: v(it.article_number),
        printedProfitCode:readPrintedCode(it.profit_code),
        readArticleCode:readPrintedCode(it.article_number),
        supplierArticleProfitCode:verifiedArticles.get(readPrintedCode(it.article_number)??"")??null,
        supplierArticleSupplierId:profitAliasSupplierId,
        name_raw: v(it.name), quantity: v(it.quantity), unit: v(it.unit) || "шт", unit_price: v(it.unit_price), line_total: v(it.line_total), discount_amount: v(it.discount_amount), discount_percent: v(it.discount_percent),
        package_size: v(it.package_size), package_unit: v(it.package_unit), vat_rate: v(it.vat_rate),
        product: { product_id: current ? auto?.product_id ?? null : null, product_label: current?.name ?? null, product_unit: current?.base_unit ?? null, profit_code: current?.profit_code ?? null },
        suggestion: m ? { source: m.source, confidence: m.confidence, reason: m.reason, candidates, product_id: m.product_id } : null,
        newCategoryId: otherCat,
        conf: { name: c(it.name), quantity: c(it.quantity), unit: c(it.unit), unit_price: c(it.unit_price), line_total: c(it.line_total), discount_amount: it.discount_amount?.value ? c(it.discount_amount) : undefined, discount_percent: it.discount_percent?.value ? c(it.discount_percent) : undefined, package_size: c(it.package_size), package_unit: c(it.package_unit) },
      };
    });
    const known = profitAliasSupplierId ? sups.find((s) => s.id === profitAliasSupplierId) : null;
    return {
      supplier: { id: known?.id ?? null, name: known?.name ?? v(x?.supplier_name), edrpou: v(x?.supplier_edrpou) || known?.edrpou || "" },
      ...(manualDefaults && { cashPurchase: true }),
      supplier_legal_type: legalType(x?.supplier_legal_type?.value),
      supplier_iban: iban,
      rejectedSupplierIban: Boolean(normalizeSupplierIban(x?.supplier_iban?.value ?? "") && !iban),
      recipient_legal_type: legalType(x?.recipient_legal_type?.value),
      recipient_name: v(x?.recipient_name), recipient_edrpou: v(x?.recipient_edrpou),
      invoice_number: v(x?.invoice_number), invoice_date: v(x?.invoice_date) || manualDefaults?.invoiceDate || "", subtotal: v(x?.subtotal), discount_amount: v(x?.discount_amount), discount_percent: v(x?.discount_percent), vat_amount: v(x?.vat_amount),
      total_amount: v(x?.total_amount), vat_rate: v(x?.vat_rate), prices_include_vat: x?.prices_include_vat?.value ?? true,
      due_date: inv.due_date ?? "", review_comment: inv.review_comment ?? "",
      items: editorItems.length ? editorItems : [{ key: "n0", name_raw: "", quantity: "", unit: "кг", unit_price: "", line_total: "", package_size: "", package_unit: "", vat_rate: "", product: { product_id: null, product_label: null, product_unit: null }, newCategoryId: otherCat, conf: {} }],
      conf: x ? {
        supplier_name: c(x.supplier_name), supplier_edrpou: x.supplier_edrpou.value ? c(x.supplier_edrpou) : undefined, invoice_number: c(x.invoice_number),
        invoice_date: c(x.invoice_date), discount_amount: x.discount_amount?.value ? c(x.discount_amount) : undefined, discount_percent: x.discount_percent?.value ? c(x.discount_percent) : undefined, subtotal: x.subtotal.value ? c(x.subtotal) : undefined, vat_amount: x.vat_amount.value ? c(x.vat_amount) : undefined, total_amount: c(x.total_amount),
        supplier_legal_type: c(x.supplier_legal_type), supplier_iban: iban ? c(x.supplier_iban) : undefined,
        recipient_legal_type: c(x.recipient_legal_type), recipient_name: c(x.recipient_name), recipient_edrpou: c(x.recipient_edrpou),
      } : {},
    };
  };

  const fromConfirmed = (): EditorInitial => ({
    supplier: { id: supplier?.id ?? null, name: supplier?.name ?? inv.supplier_name_raw ?? "", edrpou: supplier?.edrpou ?? "" },
    cashPurchase: inv.cash_purchase === true,
    supplier_legal_type: legalType(inv.supplier_legal_type), supplier_iban: inv.supplier_iban ?? "",
    recipient_legal_type: legalType(inv.recipient_legal_type), recipient_name: inv.recipient_name ?? "", recipient_edrpou: inv.recipient_edrpou ?? "",
    invoice_number: inv.invoice_number ?? "", invoice_date: inv.invoice_date ?? "",
    ...editorNumericFields({ subtotal: inv.subtotal, discount_amount: inv.discount_amount, discount_percent: inv.discount_percent,
      vat_amount: inv.vat_amount, total_amount: inv.total_amount, vat_rate: inv.vat_rate }),
    prices_include_vat: inv.prices_include_vat, due_date: inv.due_date ?? "",
    review_comment: inv.review_comment ?? "",
    items: itemRows.map((it) => ({
      key: it.id, name_raw: it.name_raw, article_number: it.article_number ?? "", unit: it.unit,
      ...editorNumericFields({ quantity: it.quantity, gross_weight: it.gross_weight, unit_price: it.unit_price, line_total: it.line_total,
        discount_amount: it.discount_amount, discount_percent: it.discount_percent, package_size: it.package_size, vat_rate: it.vat_rate }),
      package_unit: it.package_unit ?? "",
      product: { product_id: it.product_id, product_label: it.products?.name ?? null, product_unit: it.products?.base_unit ?? null, profit_code: it.products?.profit_code ?? null },
      savedLineProfitCode: it.profit_code_set ? it.profit_code : undefined, suggestion: null, newCategoryId: otherCat, conf: {},
    })),
    conf: {},
  });

  const processing = status === "recognizing" || (status === "uploaded" && (files?.length ?? 0) > 0 && !rec);
  const alertByItem = new Map((alerts ?? []).map((a) => [a.invoice_item_id, a]));
  const canDelete = status !== "confirmed" && (orgWide || inv.uploaded_by === session.id);

  return (
    <div>
      <Link href="/invoices" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-graphite"><ArrowLeft className="size-4" /> {t("inv.title")}</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">
            {inv.invoice_number ? `№ ${inv.invoice_number}` : t("upload.title")}
            {inv.invoice_date ? <span className="ml-2 text-base font-normal text-muted">{t("common.from").toLowerCase()} {formatDate(inv.invoice_date, locale)}</span> : null}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            <StatusBadge status={status} t={t} />
            {status === "confirmed" && orgWide ? <PaymentBadge status={inv.payment_status} t={t} /> : null}
            <span>{restaurant}</span>
            {supplier ? <><span>·</span><Link className="hover:text-graphite" href={orgWide ? `/suppliers/${supplier.id}` : "#"}>{supplier.name}</Link></> : null}
            {inv.total_amount ? <><span>·</span><Money value={inv.total_amount} locale={locale} className="font-medium text-graphite" /></> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {can(session.role, "exportData") ? (
            <a href={`/api/export/invoice-workbook?invoice=${id}`} className={buttonVariants({ variant:"outline" })} download>
              <Download /> {t("inv.xlsxDownload")}
            </a>
          ) : null}
          {canDelete ? <DeleteInvoiceButton invoiceId={id} /> : null}
        </div>
      </div>

      {profitSyncConfigured && status==="confirmed" ? <ProfitSyncStatus invoiceId={id} version={inv.version} job={profitSyncJob} canApprove={canApproveProfit} locale={locale} /> : null}
      {status === "confirmed" ? (
        <p className="rounded-lg border border-line bg-white px-4 py-3 text-sm font-medium">{t(inv.cash_purchase ? "inv.cashPurchase" : "inv.nonCashPurchase")}</p>
      ) : null}
      {status === "confirmed" && (inv.recipient_name || inv.recipient_legal_type || inv.supplier_legal_type || (orgWide && inv.supplier_iban)) ? (
        <Card className="mb-4">
          <CardContent className="grid gap-3 py-4 text-sm sm:grid-cols-2">
            <div><p className="text-muted">{t("inv.supplier")}</p><p>{supplier?.name ?? inv.supplier_name_raw ?? "—"}{inv.supplier_legal_type ? " · " + legalLabel(inv.supplier_legal_type) : ""}</p></div>
            <div><p className="text-muted">{t("inv.recipientName")}</p><p>{inv.recipient_name || "—"}{inv.recipient_legal_type ? " · " + legalLabel(inv.recipient_legal_type) : ""}{inv.recipient_edrpou ? " · " + inv.recipient_edrpou : ""}</p></div>
            {orgWide && inv.supplier_iban ? <div className="sm:col-span-2"><p className="text-muted">{t("inv.supplierIban")}</p><p className="break-all font-mono">{inv.supplier_iban}</p><p className="text-xs text-muted">{t("inv.supplierIbanHint")}</p></div> : null}
          </CardContent>
        </Card>
      ) : null}

      {inv.is_demo_recognition && status !== "confirmed" ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-doubt-line bg-doubt px-4 py-3 text-sm text-yellow-900">
          <Sparkles className="mt-0.5 size-4 shrink-0" /> {t("inv.demoRecognition")}
        </div>
      ) : null}
      {inv.is_duplicate_suspect && status !== "confirmed" ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-up-soft px-4 py-3 text-sm text-up">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{t("inv.duplicateWarn")}{inv.duplicate_of ? <> — <Link className="underline" href={`/invoices/${inv.duplicate_of}`}>{t("common.open")}</Link></> : null}</span>
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {processing ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
                <Loader2 className="size-8 animate-spin text-muted" />
                <div className="font-medium">{t("status.recognizing")}</div>
                <p className="max-w-sm text-sm text-muted">{t("inv.recognizingHint")}</p>
                <RecognitionPoller invoiceId={id} />
              </CardContent>
            </Card>
          ) : status === "confirmed" ? (
            <ConfirmedEditToggle invoiceId={id} version={inv.version} initial={fromConfirmed()} tolerance={tolerance} categories={cats} suppliers={sups}
              canEdit={can(session.role, "editConfirmedInvoices")} profitCatalogue={profitCatalogue}>
              <Card>
                <CardHeader><CardTitle>{t("inv.items")}</CardTitle></CardHeader>
                <CardContent className="px-0 pb-2">
                  <Table>
                    <thead><tr><Th>#</Th><Th>{t("inv.itemName")}</Th><Th className="text-right">{t("inv.qty")}</Th><Th className="text-right">{t("inv.price")}</Th><Th className="text-right">{t("inv.lineTotal")}</Th><Th className="text-right">{t("inv.priceChanges")}</Th></tr></thead>
                    <tbody>
                      {itemRows.map((it) => {
                        const a = alertByItem.get(it.id);
                        return (
                          <Tr key={it.id}>
                            <Td className="text-muted">{it.line_no}</Td>
                            <Td>
                              {it.product_id ? <Link href={orgWide ? `/products/${it.product_id}` : "#"} className="font-medium hover:underline">{it.products?.name}</Link> : it.name_raw}
                              {can(session.role, "confirmInvoices") ? <ConfirmedProfitCode key={`${it.id}:${inv.version}`}
                                invoiceId={id} itemId={it.id} version={inv.version} name={it.name_raw} code={invoiceLineProfitCode(it)}
                                catalogue={profitCatalogue} /> : null}
                              {it.article_number ? <div className="text-xs text-muted break-words">{t("inv.articleNumber")}: {it.article_number}</div> : null}
                              {it.products?.name && it.products.name !== it.name_raw ? <div className="text-xs text-muted">{it.name_raw}</div> : null}
                            </Td>
                            <Td className="text-right">{it.gross_weight != null ? <div className="text-xs text-muted">{t("inv.netWeight")}</div> : null}{formatNumber(it.quantity, locale)} {it.unit}
                              {it.gross_weight != null ? <div className="text-xs text-muted">{t("inv.grossWeight")}: {formatNumber(it.gross_weight, locale)} {it.unit}</div> : null}
                            </Td>
                            <Td className="text-right">{formatMoney(it.unit_price, locale)}</Td>
                            <Td className="text-right font-medium">{formatMoney(it.line_total, locale)}
                              {it.discount_amount != null || it.discount_percent != null ? <div className="text-xs font-normal text-muted">
                                {t("inv.lineDiscount")}: {[it.discount_percent == null ? null : formatNumber(it.discount_percent, locale) + "%", it.discount_amount == null ? null : formatMoney(it.discount_amount, locale)].filter(Boolean).join(" · ")}
                              </div> : null}
                            </Td>
                            <Td className="text-right">
                              {a ? (
                                <div>
                                  <div className="text-xs text-muted">{formatMoney(a.previous_price, locale)} → {formatMoney(a.new_price, locale)}</div>
                                  <PriceDelta diff={a.diff} pct={a.diff_pct} locale={locale} />
                                </div>
                              ) : <span className="text-muted">—</span>}
                            </Td>
                          </Tr>
                        );
                      })}
                    </tbody>
                  </Table>
                  <dl className="ml-auto mt-3 grid max-w-xs grid-cols-2 gap-x-4 gap-y-1 px-5 text-sm">
                    {inv.discount_amount != null || inv.discount_percent != null ? <><dt className="text-muted">{t("inv.documentDiscount")}</dt><dd className="text-right tabular">
                      {[inv.discount_percent == null ? null : formatNumber(inv.discount_percent, locale) + "%", inv.discount_amount == null ? null : formatMoney(inv.discount_amount, locale)].filter(Boolean).join(" · ")}
                    </dd></> : null}
                    {inv.subtotal ? <><dt className="text-muted">{t("inv.subtotal")}</dt><dd className="text-right tabular">{formatMoney(inv.subtotal, locale)}</dd></> : null}
                    {inv.vat_amount ? <><dt className="text-muted">{t("inv.vat")}</dt><dd className="text-right tabular">{formatMoney(inv.vat_amount, locale)}</dd></> : null}
                    <dt className="font-medium">{t("inv.grandTotal")}</dt><dd className="text-right font-semibold tabular">{formatMoney(inv.total_amount, locale)}</dd>
                  </dl>
                  {(inv.math_issues as unknown[])?.length ? (
                    <div className="mx-5 mt-3 rounded-lg bg-up-soft px-3 py-2 text-xs text-up">
                      {t("inv.mathIssues")}: {(inv.math_issues as { code: string }[]).map((m) => t(`inv.issue.${m.code}`, m as unknown as Record<string, string>)).join("; ")}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </ConfirmedEditToggle>
          ) : (
            <div>
              {status === "recognition_error" ? (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-up-soft px-4 py-3 text-sm text-up">
                  <span>{t(`ai.${inv.recognition_error ?? "generic"}`) !== `ai.${inv.recognition_error}` ? t(`ai.${inv.recognition_error}`) : t("ai.generic")} {t("inv.errorHint")}</span>
                  {files?.length && canRetryRecognition ? <RetryButton invoiceId={id} /> : null}
                </div>
              ) : null}
              {status === "pending_review" && rec?.manual && files?.length ? (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white px-4 py-3 text-sm">
                  <span>{t(canRetryRecognition ? "upload.manualDraftReadyForAi" : "upload.manualDraftSaved")}</span>
                  {canRetryRecognition ? <RetryButton invoiceId={id} /> : null}
                </div>
              ) : null}
              {reviewable ? (
                <>
                  <h2 className="mb-3 text-base font-semibold">{t("inv.reviewTitle")}</h2>
                  <InvoiceEditor key={`${status}:${inv.version}`} invoiceId={id} version={inv.version} initial={fromRecognition()} mode="confirm" canEditWeights={can(session.role, "editConfirmedInvoices")} categories={cats} suppliers={sups}
                    canMarkFix={status === "pending_review"} tolerance={tolerance} profitCatalogue={profitCatalogue} profitAliases={profitAliases} profitAliasSupplierId={profitAliasSupplierId} requirePhotoReview={Boolean(files?.length)} manualDefaults={manualDefaults} />
                </>
              ) : null}
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader><CardTitle>{t("inv.original")}</CardTitle></CardHeader>
            <CardContent>
              {!files?.length ? <p className="text-sm text-muted">—</p> : (
                <div className="grid grid-cols-2 gap-2">
                  {files.map((f) => (
                    <a key={f.id} href={`/api/invoices/${id}/files/${f.id}`} target="_blank" rel="noopener noreferrer"
                      className="group relative block aspect-[3/4] overflow-hidden rounded-xl border border-line bg-canvas">
                      {f.mime_type.startsWith("image/") && !/heic|heif/.test(f.mime_type) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/invoices/${id}/files/${f.id}`} alt={f.original_name} className="h-full w-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-muted"><FileText className="size-7" /><span className="line-clamp-3 break-all">{f.original_name}</span></div>
                      )}
                      <span className="absolute left-1.5 top-1.5 rounded-md bg-graphite/80 px-1.5 text-[11px] text-white">{f.page_no}</span>
                    </a>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {rec?.extraction && status !== "confirmed" ? (
            <Card>
              <CardHeader><CardTitle>{t("inv.confidence")}</CardTitle><span className="text-sm font-semibold tabular">{Math.round((Number(inv.recognition_confidence) || 0) * 100)}%</span></CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="text-xs text-muted">{inv.ai_provider} · {inv.ai_model}{rec.extraction.handwritten ? " · ✍︎" : ""}</div>
                {rec.extraction.doubts?.length ? (
                  <div>
                    <div className="mb-1 text-xs font-medium text-muted">{t("inv.aiDoubts")}</div>
                    <ul className="list-disc space-y-1 pl-4 text-yellow-900">{rec.extraction.doubts.map((d, i) => <li key={i}>{d}</li>)}</ul>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {status === "confirmed" && orgWide ? (
            <Card>
              <CardHeader><CardTitle>{t("fin.payments")}</CardTitle></CardHeader>
              <CardContent>
                <PaymentsPanel invoiceId={id} total={inv.total_amount ?? "0"} paid={inv.paid_amount} payments={(payments.data ?? []) as never}
                  accountingComment={inv.accounting_comment} dueDate={inv.due_date} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardContent className="space-y-2 text-sm">
              <Meta label={t("inv.restaurant")} value={restaurant} />
              <Meta label={t("inv.uploadedBy")} value={`${(inv.uploader as { full_name: string } | null)?.full_name ?? "—"} · ${formatDateTime(inv.created_at, locale)}`} />
              {inv.confirmed_at ? <Meta label={t("inv.confirmedBy")} value={`${(inv.confirmer as { full_name: string } | null)?.full_name ?? "—"} · ${formatDateTime(inv.confirmed_at, locale)}`} /> : null}
              {inv.review_comment ? <Meta label={t("inv.reviewComment")} value={inv.review_comment} /> : null}
              {inv.accounting_comment && orgWide ? <Meta label={t("inv.accountingComment")} value={inv.accounting_comment} /> : null}
            </CardContent>
          </Card>

          {revisions?.length ? (
            <Card>
              <CardHeader><CardTitle>{t("inv.history")}</CardTitle></CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {revisions.map((r) => (
                    <li key={r.id} className="rounded-lg bg-canvas px-3 py-2">
                      <div className="font-medium">{t("inv.revision")} {r.revision} · {formatDateTime(r.created_at, locale)}</div>
                      <div className="text-xs text-muted">{(r.users as unknown as { full_name: string } | null)?.full_name ?? "—"}{r.reason ? ` · ${r.reason}` : ""}</div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
}
