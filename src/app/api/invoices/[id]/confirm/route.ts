import { isHouseholdLine } from "@/lib/profit-sync-validation";
import { after } from "next/server";
import { processProfitJob } from "@/lib/profit-sync.server";
import { apiRoute, ApiError, dbError, parseJson, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { confirmSchema } from "@/lib/validation/invoice";
import { checkInvoiceMath } from "@/lib/invoice-math";
import { normalizeEdrpou, normalizeUnit } from "@/lib/normalize";
import { notifyInvoiceEvent, notifyPriceIncreases } from "@/lib/notifications";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Підтвердження (або редагування підтвердженої) накладної.
 * Уся робота з БД — в одній транзакції (RPC confirm_invoice). Права перевіряються в БД від імені користувача.
 */
export const maxDuration=60;
export const POST = apiRoute<{ id: string }>({ capability: "confirmInvoices", rateLimit: { limit: 60, windowSec: 300, key: "confirm" } }, async (req, { params, session }) => {
  const id = uuid.parse(params.id);
  const body = await parseJson(req, confirmSchema);
  const edrpouRaw = body.cash_purchase ? "" : body.supplier.edrpou?.replace(/\D/g, "") ?? "";
  const edrpou = normalizeEdrpou(edrpouRaw);
  if (edrpouRaw && !edrpou) throw new ApiError(422, "edrpou_invalid");

  const supabase = await createClient();
  // A previously confirmed code is already tied to an operational product.
  // Reuse it when no product was explicitly selected; the RPC still validates the code and org.
  const requestedCodes = [...new Set(body.items.flatMap((it) => !it.product_id && it.profit_code ? [it.profit_code] : []))];
  const linkedProducts = new Map<string, string>();
  for (let i = 0; i < requestedCodes.length; i += 50) {
    const { data, error } = await supabase.from("products").select("id,profit_code")
      .eq("organization_id", session.organizationId).eq("is_archived", false)
      .in("profit_code", requestedCodes.slice(i, i + 50));
    if (error) dbError(error);
    for (const row of data ?? []) if (row.profit_code) linkedProducts.set(row.profit_code, row.id);
  }
  const items = body.items.map((it) => {
    const linked = !it.product_id && it.profit_code ? linkedProducts.get(it.profit_code) : undefined;
    return { ...it, unit: normalizeUnit(it.unit), package_unit: it.package_unit ? normalizeUnit(it.package_unit) : null, ...(linked ? { product_id: linked, new_product: null } : {}) };
  });
  const {data:invoiceBefore,error:invoiceError}=await supabase.from("invoices").select("status").eq("id",id).maybeSingle();
  if(invoiceError)dbError(invoiceError);
  if(!invoiceBefore)throw new ApiError(404,"invoice_not_found");
  if(invoiceBefore.status!=="confirmed"){
    const ids=Array.from(new Set(items.flatMap(l=>l.product_id?[l.product_id]:[])));
    const {data:products,error:productError}=ids.length ? await supabase.from("products").select("id,category_id").in("id",ids) : {data:[],error:null};
    if(productError)dbError(productError);
    const {data:categories,error:categoryError}=await supabase.from("product_categories").select("id,code").eq("organization_id",session.organizationId);
    if(categoryError)dbError(categoryError);
    if(items.length&&items.every(l=>isHouseholdLine({name_raw:l.name_raw,category_code:categories?.find(c=>c.id===(l.product_id?products?.find(p=>p.id===l.product_id)?.category_id:l.new_product?.category_id))?.code??null})))
      throw new ApiError(422,"household_invoice_not_confirmed");
  }
  const admin = createAdminClient();
  const { data: tol } = await admin.from("settings").select("value").eq("organization_id", session.organizationId).eq("key", "math_tolerance").maybeSingle();
  const mathIssues = checkInvoiceMath({
    items,
    discount_amount: body.discount_amount,
    discount_percent: body.discount_percent,
    subtotal: body.subtotal,
    vat_amount: body.vat_amount,
    total_amount: body.total_amount,
    prices_include_vat: body.prices_include_vat,
  }, Number(tol?.value ?? 0.05) || 0.05);

  const { data, error } = await supabase.rpc("confirm_invoice", {
    p_invoice_id: id,
    p_expected_version: body.version,
    p_data: {
      ...(body.cash_purchase === undefined ? {} : { cash_purchase: body.cash_purchase }),
      supplier: { id: body.supplier.id ?? null, name: body.supplier.name, edrpou },
      ...(body.supplier_legal_type === undefined ? {} : { supplier_legal_type: body.supplier_legal_type }),
      ...(body.recipient_legal_type === undefined ? {} : { recipient_legal_type: body.recipient_legal_type }),
      ...(body.recipient_name === undefined ? {} : { recipient_name: body.recipient_name }),
      ...(body.recipient_edrpou === undefined ? {} : { recipient_edrpou: body.recipient_edrpou }),
      ...(body.supplier_iban === undefined ? {} : { supplier_iban: body.supplier_iban }),
      invoice_number: body.invoice_number,
      invoice_date: body.invoice_date,
      discount_amount: body.discount_amount,
      discount_percent: body.discount_percent,
      subtotal: body.subtotal,
      vat_amount: body.vat_amount,
      total_amount: body.total_amount,
      vat_rate: body.vat_rate,
      prices_include_vat: body.prices_include_vat,
      due_date: body.due_date,
      review_comment: body.review_comment,
      edit_reason: body.edit_reason,
      math_issues: mathIssues,
      items,
    },
  });
  if (error) {
    if (error.message.includes("duplicate_invoice")) {
      await admin.from("invoices").update({ is_duplicate_suspect: true, duplicate_of: error.details || null }).eq("id", id).neq("status", "confirmed");
      await notifyInvoiceEvent("duplicate_invoice", id);
    }
    dbError(error);
  }

  await notifyPriceIncreases(id);
  if (mathIssues.length > 0) await notifyInvoiceEvent("amount_mismatch", id);
  after(() => processProfitJob(id, session.organizationId).catch(() => {}));
  return { ok: true, result: data, math_issues: mathIssues };
});
