import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { getAiProvider } from "@/lib/ai";
import { prepareFile, PrepareError, type PreparedInput } from "@/lib/ai/prepare";
import { AiError } from "@/lib/ai/providers/types";
import { demoExtraction } from "@/lib/ai/demo";
import { suggestProducts } from "@/lib/ai/matching";
import type { Extraction } from "@/lib/ai/schema";
import { checkInvoiceMath } from "@/lib/invoice-math";
import { normalizeText } from "@/lib/normalize";
import { sanitizeExtraction } from "@/lib/ai/sanitize";
import { notifyInvoiceEvent } from "@/lib/notifications";

/** Повний цикл розпізнавання накладної. Викликається у фоні після завантаження. */
export async function recognizeInvoice(invoiceId: string, requestGatewayToken?: string): Promise<void> {
  const admin = createAdminClient();
  const { data: inv } = await admin.from("invoices").select("id, organization_id, restaurant_id, status, is_duplicate_suspect").eq("id", invoiceId).maybeSingle();
  if (!inv) return;
  if (inv.status === "confirmed") return;

  await admin.from("invoices").update({ status: "recognizing", recognition_error: null }).eq("id", invoiceId);

  try {
    const ai = getAiProvider(requestGatewayToken);
    let extraction: Extraction;
    let demo = false;

    if (!ai) {
      if (!env.demoMode) throw new AiError("ai_not_configured");
      extraction = await demoExtraction(admin, inv.organization_id);
      demo = true;
    } else {
      const { data: files } = await admin.from("invoice_files").select("storage_path, mime_type, original_name, is_verified")
        .eq("invoice_id", invoiceId).order("page_no");
      const verified = (files ?? []).filter((f) => f.is_verified);
      if (verified.length === 0) throw new AiError("no_files");
      const inputs: PreparedInput[] = [];
      for (const f of verified) {
        const { data: blob, error } = await admin.storage.from("invoices").download(f.storage_path);
        if (error || !blob) throw new AiError("storage_error", error?.message);
        inputs.push(await prepareFile(Buffer.from(await blob.arrayBuffer()), f.mime_type, f.original_name));
      }
      extraction = await ai.extractInvoice(inputs);
    }

    if (extraction.document_type !== "invoice") throw new AiError(extraction.document_type);
    extraction = sanitizeExtraction(extraction);

    // постачальник (для аліасів і перевірки дубліката)
    let supplierId: string | null = null;
    if (extraction.supplier_edrpou.value) {
      const { data } = await admin.from("suppliers").select("id").eq("organization_id", inv.organization_id)
        .eq("edrpou", extraction.supplier_edrpou.value).maybeSingle();
      supplierId = data?.id ?? null;
    }
    if (!supplierId && extraction.supplier_name.value) {
      const { data } = await admin.from("suppliers").select("id").eq("organization_id", inv.organization_id)
        .eq("normalized_name", normalizeText(extraction.supplier_name.value)).limit(1).maybeSingle();
      supplierId = data?.id ?? null;
    }

    const lines = extraction.items.map((it) => ({ name: it.name.value ?? "", unit: it.unit.value ?? "шт" }));
    const matches = await suggestProducts(admin, inv.organization_id, supplierId, lines, demo || ai?.name === "vercel_gateway" ? null : ai);

    const { data: tolSetting } = await admin.from("settings").select("value")
      .eq("organization_id", inv.organization_id).eq("key", "math_tolerance").maybeSingle();
    const mathIssues = checkInvoiceMath({
      discount_amount: extraction.discount_amount?.value,
      discount_percent: extraction.discount_percent?.value,
      items: extraction.items.map((i) => ({ quantity: i.quantity.value, unit_price: i.unit_price.value, line_total: i.line_total.value, discount_amount: i.discount_amount?.value, discount_percent: i.discount_percent?.value })),
      subtotal: extraction.subtotal.value,
      vat_amount: extraction.vat_amount.value,
      total_amount: extraction.total_amount.value,
      prices_include_vat: extraction.prices_include_vat.value ?? true,
    }, Number(tolSetting?.value ?? 0.05) || 0.05);

    // перевірка дубліката (та сама накладна вже підтверджена)
    let duplicateOf: string | null = null;
    if (supplierId && extraction.invoice_number.value && extraction.invoice_date.value) {
      const { data: dups } = await admin.from("invoices").select("id, invoice_number")
        .eq("organization_id", inv.organization_id).eq("status", "confirmed").eq("supplier_id", supplierId)
        .eq("invoice_date", extraction.invoice_date.value).neq("id", invoiceId).limit(50);
      duplicateOf = dups?.find((d) => normalizeText(d.invoice_number) === normalizeText(extraction.invoice_number.value))?.id ?? null;
    }

    const required = [extraction.invoice_number.value, extraction.invoice_date.value, extraction.total_amount.value,
      extraction.supplier_name.value ?? extraction.supplier_edrpou.value];
    const missingRequired = required.some((v) => !v) || extraction.items.length === 0;
    const status = mathIssues.length > 0 || missingRequired ? "needs_fix" : "pending_review";

    await admin.from("invoices").update({
      status,
      recognition: { extraction, matches, demo, supplier_id: supplierId },
      recognition_confidence: Math.max(0, Math.min(1, extraction.overall_confidence)).toFixed(3),
      recognition_error: null,
      ai_provider: demo ? "demo" : ai!.name,
      ai_model: demo ? "demo" : ai!.model,
      is_demo_recognition: demo,
      math_issues: mathIssues,
      invoice_number: extraction.invoice_number.value,
      invoice_date: extraction.invoice_date.value,
      supplier_name_raw: extraction.supplier_name.value,
      supplier_edrpou_raw: extraction.supplier_edrpou.value,
      supplier_id: supplierId,
      subtotal: extraction.subtotal.value,
      vat_amount: extraction.vat_amount.value,
      total_amount: extraction.total_amount.value,
      prices_include_vat: extraction.prices_include_vat.value ?? true,
      is_duplicate_suspect: Boolean(duplicateOf || inv.is_duplicate_suspect),
      duplicate_of: duplicateOf,
    }).eq("id", invoiceId);

    if (duplicateOf) await notifyInvoiceEvent("duplicate_invoice", invoiceId);
    if (mathIssues.length > 0) await notifyInvoiceEvent("amount_mismatch", invoiceId);
  } catch (e) {
    const code = e instanceof AiError || e instanceof PrepareError ? e.code : "generic";
    console.error("[recognize]", invoiceId, code, (e as Error).message);
    await admin.from("invoices").update({ status: "recognition_error", recognition_error: code }).eq("id", invoiceId);
    await notifyInvoiceEvent("recognition_error", invoiceId, { message: `ai.${code}` });
  }
}
