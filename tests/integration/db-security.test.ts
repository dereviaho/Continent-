/**
 * Інтеграційні тести безпеки та бізнес-логіки БД (RLS, транзакція підтвердження, оплати).
 * Потрібна база з демо-даними: `npx supabase start && npx supabase db reset && npm run seed:demo`.
 * Запуск: npm run test:integration
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local" });
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const PW = process.env.DEMO_PASSWORD!;
const enabled = Boolean(URL && ANON && SERVICE && PW && process.env.RUN_INTEGRATION === "1");

async function login(email: string) {
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: PW });
  if (error) throw error;
  return c;
}

describe.skipIf(!enabled)("безпека та бізнес-логіка БД", () => {
  let owner: SupabaseClient, accountant: SupabaseClient, chef: SupabaseClient, anon: SupabaseClient, admin: SupabaseClient;
  let orgId: string, hgb: string, other: string, chefId: string;
  const uniq = Date.now().toString().slice(-6);

  beforeAll(async () => {
    [owner, accountant, chef] = await Promise.all([login("owner@demo.continent.test"), login("accountant@demo.continent.test"), login("chef@demo.continent.test")]);
    anon = createClient(URL, ANON, { auth: { persistSession: false } });
    admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
    const { data: org } = await admin.from("organizations").select("id").eq("is_demo", true).single();
    orgId = org!.id;
    const { data: rs } = await admin.from("restaurants").select("id, name").eq("organization_id", orgId);
    hgb = rs!.find((r) => r.name === "Happy Grill Bar")!.id;
    other = rs!.find((r) => r.name === "La Liguria")!.id;
    chefId = (await chef.auth.getUser()).data.user!.id;
  });

  async function newInvoice(client: SupabaseClient, restaurant: string, uploader: string) {
    const { data, error } = await client.from("invoices").insert({ organization_id: orgId, restaurant_id: restaurant, uploaded_by: uploader, status: "uploaded" }).select("id").single();
    if (error) throw error;
    await admin.from("invoices").update({ status: "pending_review" }).eq("id", data.id);
    return data.id as string;
  }
  const payload = (number: string, price: string, date = "2026-11-20") => ({
    supplier: { name: `ТОВ «Тест-Інтеграція ${uniq}» [ТЕСТ]`, edrpou: `9999${uniq.slice(-4)}` },
    invoice_number: number, invoice_date: date, total_amount: (Number(price) * 10).toFixed(2), prices_include_vat: true,
    items: [{ name_raw: `Тестовий товар ${uniq}`, new_product: { name: `Тестовий товар ${uniq}`, unit: "кг" }, quantity: "10", unit: "кг", unit_price: price, line_total: (Number(price) * 10).toFixed(2) }],
  });

  it("анонім не бачить жодних даних", async () => {
    for (const table of ["invoices", "payments", "suppliers", "users", "audit_logs", "restaurants"]) {
      const { data } = await anon.from(table).select("*").limit(1);
      expect(data ?? [], table).toHaveLength(0);
    }
  });

  it("шеф бачить лише накладні свого ресторану", async () => {
    const { data } = await chef.from("invoices").select("restaurant_id").limit(1000);
    expect(data!.length).toBeGreaterThan(0);
    expect(new Set(data!.map((i) => i.restaurant_id))).toEqual(new Set([hgb]));
    const { data: rs } = await chef.from("restaurants").select("id");
    expect(rs!.map((r) => r.id)).toEqual([hgb]);
  });

  it("шеф не має доступу до оплат, журналу та чужого ресторану", async () => {
    expect((await chef.from("payments").select("id").limit(5)).data).toHaveLength(0);
    expect((await chef.from("audit_logs").select("id").limit(5)).data).toHaveLength(0);
    const { error } = await chef.from("invoices").insert({ organization_id: orgId, restaurant_id: other, uploaded_by: chefId, status: "uploaded" });
    expect(error).not.toBeNull();
    const { error: payErr } = await chef.from("payments").insert({ organization_id: orgId, invoice_id: "00000000-0000-0000-0000-000000000000", amount: 1, created_by: chefId });
    expect(payErr).not.toBeNull();
  });

  it("бухгалтер бачить усі ресторани, але не журнал дій", async () => {
    const { data } = await accountant.from("invoices").select("restaurant_id").limit(1000);
    expect(new Set(data!.map((i) => i.restaurant_id)).size).toBeGreaterThan(1);
    expect((await accountant.from("audit_logs").select("id").limit(1)).data).toHaveLength(0);
    expect((await owner.from("audit_logs").select("id").limit(1)).data!.length).toBe(1);
  });

  it("статус «Підтверджена» не можна встановити напряму — лише через транзакцію", async () => {
    const id = await newInvoice(chef, hgb, chefId);
    await chef.from("invoices").update({ status: "confirmed" }).eq("id", id);
    const { data } = await admin.from("invoices").select("status").eq("id", id).single();
    expect(data!.status).not.toBe("confirmed");
    // позиції та історію цін теж не можна писати напряму
    const { error } = await chef.from("invoice_items").insert({ organization_id: orgId, invoice_id: id, line_no: 1, name_raw: "x", quantity: 1, unit: "кг", unit_price: 1, line_total: 1 });
    expect(error).not.toBeNull();
  });

  it("підтвердження: історія цін, підвищення, захист від дубліката та версій", async () => {
    const a = await newInvoice(chef, hgb, chefId);
    const r1 = await chef.rpc("confirm_invoice", { p_invoice_id: a, p_data: payload(`INT-${uniq}-1`, "150", "2026-11-10"), p_expected_version: 1 });
    expect(r1.error).toBeNull();

    const b = await newInvoice(chef, hgb, chefId);
    const r2 = await chef.rpc("confirm_invoice", { p_invoice_id: b, p_data: payload(`INT-${uniq}-2`, "175", "2026-11-15"), p_expected_version: 1 });
    expect(r2.error).toBeNull();
    const alerts = (r2.data as { alerts: { direction: string; previous_price: number; new_price: number }[] }).alerts;
    expect(alerts).toHaveLength(1);
    expect(alerts[0].direction).toBe("increase");
    const { data: pa } = await admin.from("price_alerts").select("diff, diff_pct").eq("invoice_id", b).single();
    expect(Number(pa!.diff)).toBe(25);
    expect(Number(pa!.diff_pct)).toBe(16.67);

    // повторне підтвердження тієї ж накладної (постачальник + номер + дата) блокується
    const c = await newInvoice(chef, hgb, chefId);
    const dup = await chef.rpc("confirm_invoice", { p_invoice_id: c, p_data: payload(`INT-${uniq}-2`, "175", "2026-11-15"), p_expected_version: 1 });
    expect(dup.error?.message).toContain("duplicate_invoice");

    // застаріла версія
    const stale = await owner.rpc("confirm_invoice", { p_invoice_id: b, p_data: payload(`INT-${uniq}-2`, "170", "2026-11-15"), p_expected_version: 1 });
    expect(stale.error?.message).toContain("version_conflict");

    // шеф не може редагувати підтверджену; керівник — може, з історією редагування
    const chefEdit = await chef.rpc("confirm_invoice", { p_invoice_id: b, p_data: payload(`INT-${uniq}-2`, "170", "2026-11-15"), p_expected_version: 2 });
    expect(chefEdit.error?.message).toContain("forbidden_edit_confirmed");
    const ownerEdit = await owner.rpc("confirm_invoice", { p_invoice_id: b, p_data: { ...payload(`INT-${uniq}-2`, "170", "2026-11-15"), edit_reason: "тест" }, p_expected_version: 2 });
    expect(ownerEdit.error).toBeNull();
    const { data: revs } = await admin.from("invoice_revisions").select("revision").eq("invoice_id", b);
    expect(revs).toHaveLength(1);
    const { data: pa2 } = await admin.from("price_alerts").select("diff").eq("invoice_id", b).single();
    expect(Number(pa2!.diff)).toBe(20);

    // постачальник не дублюється (ідентифікація за ЄДРПОУ)
    const { data: sups } = await admin.from("suppliers").select("id").eq("organization_id", orgId).eq("edrpou", `9999${uniq.slice(-4)}`);
    expect(sups).toHaveLength(1);
  });

  it("оплати: частково → оплачено, перевищення боргу заборонене, лише для підтверджених", async () => {
    const id = await newInvoice(chef, hgb, chefId);
    const ownerId = (await owner.auth.getUser()).data.user!.id;
    const early = await owner.from("payments").insert({ organization_id: orgId, invoice_id: id, amount: 10, created_by: ownerId });
    expect(early.error?.message).toContain("payment_requires_confirmed_invoice");
    await chef.rpc("confirm_invoice", { p_invoice_id: id, p_data: payload(`INT-${uniq}-3`, "100", "2026-11-18"), p_expected_version: 1 });
    expect((await owner.from("payments").insert({ organization_id: orgId, invoice_id: id, amount: 400, created_by: ownerId })).error).toBeNull();
    let inv = (await admin.from("invoices").select("payment_status, paid_amount").eq("id", id).single()).data!;
    expect(inv.payment_status).toBe("partial");
    const over = await accountant.from("payments").insert({ organization_id: orgId, invoice_id: id, amount: 700, created_by: (await accountant.auth.getUser()).data.user!.id });
    expect(over.error?.message).toContain("payment_exceeds_debt");
    expect((await accountant.from("payments").insert({ organization_id: orgId, invoice_id: id, amount: 600, created_by: (await accountant.auth.getUser()).data.user!.id })).error).toBeNull();
    inv = (await admin.from("invoices").select("payment_status, paid_amount").eq("id", id).single()).data!;
    expect(inv.payment_status).toBe("paid");
    expect(Number(inv.paid_amount)).toBe(1000);
  });

  it("сховище документів: шеф не може читати файли іншого ресторану", async () => {
    const path = `${orgId}/${other}/${crypto.randomUUID()}/test.pdf`;
    await admin.storage.from("invoices").upload(path, new Blob(["%PDF-1.4 test"], { type: "application/pdf" }));
    const { error } = await chef.storage.from("invoices").createSignedUrl(path, 60);
    expect(error).not.toBeNull();
    const { error: okErr } = await owner.storage.from("invoices").createSignedUrl(path, 60);
    expect(okErr).toBeNull();
    // бакет приватний — публічного посилання немає
    const pub = await fetch(`${URL}/storage/v1/object/public/invoices/${path}`);
    expect(pub.status).toBeGreaterThanOrEqual(400);
    await admin.storage.from("invoices").remove([path]);
  });

  it("rate limit працює між запитами", async () => {
    const key = `test:${uniq}`;
    const results = [];
    for (let i = 0; i < 4; i++) results.push((await admin.rpc("check_rate_limit", { p_key: key, p_limit: 3, p_window_seconds: 60 })).data);
    expect(results).toEqual([true, true, true, false]);
    const { error } = await chef.rpc("check_rate_limit", { p_key: key, p_limit: 3, p_window_seconds: 60 });
    expect(error).not.toBeNull(); // недоступно користувачам
  });

  it("нормалізація в SQL збігається з TypeScript", async () => {
    const { normalizeText } = await import("@/lib/normalize");
    const samples = ["  Картопля  СВІЖА, «Ґала»", "Філе куряче (охол.)", "М’ясо 'Ёлка'", "Coca-Cola 0,5 л"];
    for (const s of samples) {
      const { data } = await admin.rpc("normalize_text", { t: s });
      expect(data).toBe(normalizeText(s));
    }
  });
});
