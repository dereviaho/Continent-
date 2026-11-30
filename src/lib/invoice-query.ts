import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parsePeriod } from "@/lib/periods";
import { normalizeText } from "@/lib/normalize";

export type SearchParams = Record<string, string | string[] | undefined>;

const STATUSES = ["uploaded", "recognizing", "pending_review", "confirmed", "needs_fix", "recognition_error"];
const PAY = ["unpaid", "partial", "paid"];

export interface InvoiceFilters {
  q: string;
  product: string;
  restaurant: string | null;
  supplier: string | null;
  status: string | null;
  payment: string | null;
  amountFrom: string | null;
  amountTo: string | null;
  period: string;
  from: string | null;
  to: string | null;
  page: number;
}

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
const uuidOrNull = (v: string) => (/^[0-9a-f-]{36}$/i.test(v) ? v : null);
const numOrNull = (v: string) => (/^\d+([.,]\d+)?$/.test(v) ? v.replace(",", ".") : null);

export function parseInvoiceFilters(sp: SearchParams): InvoiceFilters {
  const { period, from, to } = parsePeriod(sp, "all");
  return {
    q: str(sp.q).slice(0, 100),
    product: str(sp.product).slice(0, 100),
    restaurant: uuidOrNull(str(sp.restaurant)),
    supplier: uuidOrNull(str(sp.supplier)),
    status: STATUSES.includes(str(sp.status)) ? str(sp.status) : null,
    payment: PAY.includes(str(sp.payment)) ? str(sp.payment) : null,
    amountFrom: numOrNull(str(sp.amount_from)),
    amountTo: numOrNull(str(sp.amount_to)),
    period, from, to,
    page: Math.max(1, Math.min(10000, Number(str(sp.page)) || 1)),
  };
}

export const INVOICE_SELECT =
  "id, invoice_number, invoice_date, status, payment_status, total_amount, paid_amount, due_date, created_at, restaurant_id, supplier_id, supplier_name_raw, is_duplicate_suspect, accounting_comment, restaurants(name), suppliers(name, edrpou)";

/** Застосовує фільтри до запиту накладних (RLS забезпечує ізоляцію ресторанів). */
export async function buildInvoiceQuery(supabase: SupabaseClient, f: InvoiceFilters, select = INVOICE_SELECT) {
  let q = supabase.from("invoices").select(select, { count: "exact" });
  if (f.restaurant) q = q.eq("restaurant_id", f.restaurant);
  if (f.supplier) q = q.eq("supplier_id", f.supplier);
  if (f.status) q = q.eq("status", f.status);
  if (f.payment) q = q.eq("payment_status", f.payment).eq("status", "confirmed");
  if (f.amountFrom) q = q.gte("total_amount", f.amountFrom);
  if (f.amountTo) q = q.lte("total_amount", f.amountTo);
  if (f.from) q = q.gte("invoice_date", f.from);
  if (f.to) q = q.lte("invoice_date", f.to);
  if (f.q) {
    const safe = f.q.replace(/[%,()*\\]/g, " ").trim();
    const { data: sups } = await supabase.from("suppliers").select("id").or(`name.ilike.%${safe}%,edrpou.ilike.%${safe}%`).limit(200);
    const supIds = (sups ?? []).map((s) => s.id);
    const parts = [`invoice_number.ilike.%${safe}%`, `supplier_name_raw.ilike.%${safe}%`];
    if (supIds.length) parts.push(`supplier_id.in.(${supIds.join(",")})`);
    q = q.or(parts.join(","));
  }
  if (f.product) {
    const n = normalizeText(f.product).replace(/[%,()*\\]/g, " ");
    const safe = f.product.replace(/[%,()*\\]/g, " ").trim();
    const { data: prods } = await supabase.from("products").select("id").ilike("normalized_name", `%${n}%`).limit(200);
    const pids = (prods ?? []).map((p) => p.id);
    let itemsQ = supabase.from("invoice_items").select("invoice_id").limit(2000);
    itemsQ = pids.length ? itemsQ.or(`name_raw.ilike.%${safe}%,product_id.in.(${pids.join(",")})`) : itemsQ.ilike("name_raw", `%${safe}%`);
    const { data: items } = await itemsQ;
    const ids = [...new Set((items ?? []).map((i) => i.invoice_id))];
    q = q.in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  }
  // обгортка в обʼєкт, щоб await не виконав запит передчасно
  return { query: q.order("invoice_date", { ascending: false, nullsFirst: true }).order("created_at", { ascending: false }) };
}

/** Завантажує всі рядки запиту сторінками по 1000 (обмеження PostgREST). */
export async function fetchAll<T>(make: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, max = 50000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await make(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
