import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "@/lib/invoice-query";
import type { PurchaseLine } from "@/lib/analytics-core";

export interface AnalyticsFilters {
  from: string | null;
  to: string | null;
  restaurant?: string | null;
  supplier?: string | null;
  category?: string | null;
  product?: string | null;
}

export async function fetchPurchaseLines(supabase: SupabaseClient, f: AnalyticsFilters): Promise<PurchaseLine[]> {
  return fetchAll<PurchaseLine>((a, b) => {
    let q = supabase.from("purchase_lines").select("*");
    if (f.from) q = q.gte("invoice_date", f.from);
    if (f.to) q = q.lte("invoice_date", f.to);
    if (f.restaurant) q = q.eq("restaurant_id", f.restaurant);
    if (f.supplier) q = q.eq("supplier_id", f.supplier);
    if (f.category) q = q.eq("category_id", f.category);
    if (f.product) q = q.eq("product_id", f.product);
    return q.order("invoice_date").order("item_id").range(a, b);
  });
}

export interface InvoiceRow {
  id: string;
  restaurant_id: string;
  supplier_id: string | null;
  invoice_date: string | null;
  status: string;
  payment_status: string;
  total_amount: string | null;
  paid_amount: string;
  due_date: string | null;
  created_at: string;
}

export async function fetchInvoiceRows(supabase: SupabaseClient, f: AnalyticsFilters, confirmedOnly = false): Promise<InvoiceRow[]> {
  return fetchAll<InvoiceRow>((a, b) => {
    let q = supabase.from("invoices").select("id, restaurant_id, supplier_id, invoice_date, status, payment_status, total_amount, paid_amount, due_date, created_at");
    if (confirmedOnly) q = q.eq("status", "confirmed");
    if (f.from) q = q.gte("invoice_date", f.from);
    if (f.to) q = q.lte("invoice_date", f.to);
    if (f.restaurant) q = q.eq("restaurant_id", f.restaurant);
    if (f.supplier) q = q.eq("supplier_id", f.supplier);
    return q.order("created_at").range(a, b);
  });
}

export interface AlertRow {
  id: string;
  product_id: string;
  supplier_id: string | null;
  restaurant_id: string;
  invoice_id: string;
  invoice_date: string;
  previous_date: string | null;
  unit: string;
  previous_price: string;
  new_price: string;
  diff: string;
  diff_pct: string;
  direction: "increase" | "decrease";
  products: { name: string } | null;
  suppliers: { name: string } | null;
  restaurants: { name: string } | null;
}

export async function fetchAlerts(supabase: SupabaseClient, f: AnalyticsFilters, direction?: "increase" | "decrease"): Promise<AlertRow[]> {
  return fetchAll<AlertRow>((a, b) => {
    let q = supabase.from("price_alerts").select("id, product_id, supplier_id, restaurant_id, invoice_id, invoice_date, previous_date, unit, previous_price, new_price, diff, diff_pct, direction, products(name), suppliers(name), restaurants(name)");
    if (direction) q = q.eq("direction", direction);
    if (f.from) q = q.gte("invoice_date", f.from);
    if (f.to) q = q.lte("invoice_date", f.to);
    if (f.restaurant) q = q.eq("restaurant_id", f.restaurant);
    if (f.supplier) q = q.eq("supplier_id", f.supplier);
    if (f.product) q = q.eq("product_id", f.product);
    return q.order("invoice_date", { ascending: false }).range(a, b) as unknown as PromiseLike<{ data: AlertRow[] | null; error: unknown }>;
  });
}
