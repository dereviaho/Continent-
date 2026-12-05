/**
 * ДЕМОНСТРАЦІЙНІ ДАНІ. Усі записи явно позначені як тестові ([ТЕСТ], TEST-, організація is_demo=true).
 * Запускається лише в демо-середовищі (NEXT_PUBLIC_DEMO_MODE=true). Не імпортує server-only, щоб працювати зі скрипта.
 */
import { createClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";

export const DEMO_USERS = {
  owner: { email: "owner@demo.continent.test", full_name: "Олена Керівник (ТЕСТ)", position: "Власник мережі" },
  accountant: { email: "accountant@demo.continent.test", full_name: "Ірина Бухгалтер (ТЕСТ)", position: "Головний бухгалтер" },
  restaurant_admin: { email: "chef@demo.continent.test", full_name: "Андрій Шеф (ТЕСТ)", position: "Шеф-кухар Happy Grill Bar" },
} as const;

export const RESTAURANTS = ["La Liguria", "Happy Grill Bar", "Kinkao", "Kaliba House", "Їдальня №1"];

const SUPPLIERS = [
  { key: "meat1", name: "ТОВ «Мʼясний Двір» [ТЕСТ]", edrpou: "99990001", cats: ["meat"] },
  { key: "fish", name: "ТОВ «Морепродукти Півдня» [ТЕСТ]", edrpou: "99990002", cats: ["fish"] },
  { key: "veg1", name: "ФОП Коваленко О.П. [ТЕСТ]", edrpou: "9999000003", cats: ["vegetables", "fruits"] },
  { key: "veg2", name: "ТОВ «Агро-Свіже» [ТЕСТ]", edrpou: "99990004", cats: ["vegetables", "fruits"] },
  { key: "dairy", name: "ТОВ «Молочна Долина» [ТЕСТ]", edrpou: "99990005", cats: ["dairy"] },
  { key: "grocery", name: "ТОВ «Бакалія Опт» [ТЕСТ]", edrpou: "99990006", cats: ["grocery"] },
  { key: "drinks", name: "ТОВ «Напої Україна» [ТЕСТ]", edrpou: "99990007", cats: ["drinks"] },
  { key: "wine", name: "ТОВ «Вин Імпорт» [ТЕСТ]", edrpou: "99990008", cats: ["alcohol"] },
  { key: "meat2", name: "ТОВ «Холод-Продукт» [ТЕСТ]", edrpou: "99990009", cats: ["frozen", "meat"] },
  { key: "house", name: "ТОВ «ГоспТорг» [ТЕСТ]", edrpou: "99990010", cats: ["household", "packaging"] },
];

// [назва, категорія, одиниця, базова ціна, назва у постачальника (рос.) — для демонстрації аліасів]
const PRODUCTS: [string, string, string, number, string?][] = [
  ["Філе куряче охолоджене", "meat", "кг", 150, "Филе куриное охлажденное"],
  ["Стегно куряче", "meat", "кг", 120],
  ["Свинина ошийок", "meat", "кг", 230, "Свинина шея"],
  ["Яловичина вирізка", "meat", "кг", 520],
  ["Фарш яловичий", "meat", "кг", 260],
  ["Качина грудка", "meat", "кг", 480],
  ["Лосось охолоджений", "fish", "кг", 780, "Лосось охлажденный"],
  ["Креветки 16/20 заморожені", "fish", "кг", 620],
  ["Дорадо охолоджена", "fish", "кг", 420],
  ["Мідії в стулках", "fish", "кг", 260],
  ["Картопля", "vegetables", "кг", 18, "Картофель"],
  ["Цибуля ріпчаста", "vegetables", "кг", 16, "Лук репчатый"],
  ["Морква", "vegetables", "кг", 17, "Морковь"],
  ["Помідори", "vegetables", "кг", 75, "Помидоры"],
  ["Огірки", "vegetables", "кг", 70, "Огурцы"],
  ["Перець болгарський", "vegetables", "кг", 110],
  ["Салат Айсберг", "vegetables", "шт", 45],
  ["Часник", "vegetables", "кг", 140, "Чеснок"],
  ["Шампіньйони", "vegetables", "кг", 95, "Шампиньоны"],
  ["Авокадо Хасс", "vegetables", "шт", 52],
  ["Лимон", "fruits", "кг", 85],
  ["Лайм", "fruits", "кг", 160],
  ["Апельсин", "fruits", "кг", 60],
  ["Банан", "fruits", "кг", 55],
  ["Молоко 2,5%", "dairy", "л", 38],
  ["Вершки 33%", "dairy", "л", 165, "Сливки 33%"],
  ["Сир Моцарела", "dairy", "кг", 290, "Сыр Моцарелла"],
  ["Сир Пармезан", "dairy", "кг", 820],
  ["Масло вершкове 82%", "dairy", "кг", 380],
  ["Сметана 20%", "dairy", "кг", 95],
  ["Яйця курячі С1", "dairy", "шт", 4.8],
  ["Борошно пшеничне вищий ґатунок", "grocery", "кг", 22, "Мука пшеничная высший сорт"],
  ["Рис Басматі", "grocery", "кг", 85],
  ["Паста Спагеті", "grocery", "кг", 95],
  ["Олія соняшникова", "grocery", "л", 70],
  ["Олія оливкова Extra Virgin", "grocery", "л", 420],
  ["Цукор", "grocery", "кг", 32],
  ["Соус соєвий", "grocery", "л", 140],
  ["Coca-Cola 0,5 л", "drinks", "шт", 28],
  ["Вода мінеральна 0,5 л", "drinks", "шт", 15],
  ["Сік апельсиновий 1 л", "drinks", "шт", 65],
  ["Кава в зернах", "drinks", "кг", 780],
  ["Вино Prosecco 0,75 л", "alcohol", "пл", 320],
  ["Пиво світле 0,5 л", "alcohol", "шт", 42],
  ["Віскі 0,7 л", "alcohol", "пл", 980],
  ["Картопля фрі заморожена", "frozen", "кг", 85],
  ["Рукавички нітрилові", "household", "уп", 220],
  ["Миючий засіб для посуду", "household", "л", 95],
  ["Контейнер 500 мл", "packaging", "шт", 4.5],
  ["Пакет паперовий", "packaging", "шт", 3.2],
];

/** Детермінований генератор (відтворювані демо-дані). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function isoDaysAgo(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export interface SeedOptions {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  password: string;
  log?: (s: string) => void;
}

export async function seedDemo(opts: SeedOptions): Promise<{ organizationId: string; created: boolean }> {
  const log = opts.log ?? (() => {});
  if (!opts.password || opts.password.length < 8) throw new Error("DEMO_PASSWORD (min 8 chars) is required for the demo environment");
  const admin = createClient(opts.url, opts.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: existing } = await admin.from("organizations").select("id").eq("is_demo", true).maybeSingle();
  if (existing) {
    log("Demo organization already exists — skipping");
    return { organizationId: existing.id, created: false };
  }

  log("Creating demo organization");
  const { data: org, error: orgErr } = await admin.from("organizations")
    .insert({ name: "Continent Demo (тестові дані)", is_demo: true }).select("id").single();
  if (orgErr || !org) throw new Error(orgErr?.message);
  const orgId = org.id as string;

  const { data: rests } = await admin.from("restaurants")
    .insert(RESTAURANTS.map((name, i) => ({ organization_id: orgId, name, sort_order: i, address: `м. Київ (тестова адреса ${i + 1})` })))
    .select("id, name");
  const restByName = new Map((rests ?? []).map((r) => [r.name as string, r.id as string]));

  const { data: sups } = await admin.from("suppliers").insert(SUPPLIERS.map((s, i) => ({
    organization_id: orgId, name: s.name, edrpou: s.edrpou,
    contact_person: `Менеджер ${i + 1} (ТЕСТ)`, phone: `+38050000${String(i + 1).padStart(4, "0")}`,
    email: `supplier${i + 1}@demo.continent.test`, iban: `UA9930000000000000000000${String(i + 1).padStart(5, "0")}`,
    bank_name: "Тестовий банк", notes: "Тестовий постачальник для демонстрації",
  }))).select("id, edrpou");
  const supByKey = new Map(SUPPLIERS.map((s) => [s.key, sups!.find((x) => x.edrpou === s.edrpou)!.id as string]));

  const { data: cats } = await admin.from("product_categories").select("id, code").eq("organization_id", orgId);
  const catByCode = new Map((cats ?? []).map((c) => [c.code as string, c.id as string]));
  const { data: prods } = await admin.from("products").insert(PRODUCTS.map(([name, cat, unit]) => ({
    organization_id: orgId, name, category_id: catByCode.get(cat), base_unit: unit,
  }))).select("id, name");
  const prodByName = new Map((prods ?? []).map((p) => [p.name as string, p.id as string]));

  log("Creating demo users");
  const userIds: Record<string, string> = {};
  for (const [role, u] of Object.entries(DEMO_USERS)) {
    const { data: au, error } = await admin.auth.admin.createUser({ email: u.email, password: opts.password, email_confirm: true });
    let uid = au?.user?.id;
    if (error || !uid) {
      // користувач уже існує в Auth (повторне розгортання) — оновлюємо пароль
      const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
      uid = list?.users.find((x) => x.email === u.email)?.id;
      if (!uid) throw new Error(error?.message ?? "cannot create demo user");
      await admin.auth.admin.updateUserById(uid, { password: opts.password });
    }
    userIds[role] = uid;
    await admin.from("users").upsert({
      id: uid, organization_id: orgId, email: u.email, full_name: u.full_name, position: u.position, locale: "uk",
      notify_prefs: { price_increase: role !== "restaurant_admin", duplicate_invoice: role !== "restaurant_admin", recognition_error: role === "owner", amount_mismatch: role !== "restaurant_admin", telegram: true },
    });
    await admin.from("user_roles").upsert({ user_id: uid, organization_id: orgId, role });
  }
  await admin.from("restaurant_users").insert({ user_id: userIds.restaurant_admin, restaurant_id: restByName.get("Happy Grill Bar") });

  // Підтвердження накладних — через реальну транзакційну функцію від імені тестового керівника
  const owner = createClient(opts.url, opts.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: signErr } = await owner.auth.signInWithPassword({ email: DEMO_USERS.owner.email, password: opts.password });
  if (signErr) throw new Error(`demo owner sign-in failed: ${signErr.message}`);

  log("Creating 30 confirmed demo invoices");
  const rand = rng(20261201);
  const restIds = [...restByName.values()];
  const supplierFactor: Record<string, number> = { veg1: 0, veg2: 0.08, meat1: 0, meat2: 0.06 };
  const invoicesMeta: { id: string; total: Decimal; date: string; idx: number }[] = [];

  const plan: { daysAgo: number; supplier: string; restaurant: string; forced?: [string, number, number][] }[] = [];
  for (let i = 0; i < 30; i++) {
    const supplier = SUPPLIERS[Math.floor(rand() * SUPPLIERS.length)].key;
    plan.push({ daysAgo: 85 - i * 2.8, supplier, restaurant: restIds[Math.floor(rand() * restIds.length)] });
  }
  // Приклад зі специфікації: Філе куряче 150 → 175 грн/кг у Happy Grill Bar
  plan[4] = { daysAgo: 60, supplier: "meat1", restaurant: restByName.get("Happy Grill Bar")!, forced: [["Філе куряче охолоджене", 20, 150], ["Свинина ошийок", 10, 230]] };
  plan[25] = { daysAgo: 6, supplier: "meat1", restaurant: restByName.get("Happy Grill Bar")!, forced: [["Філе куряче охолоджене", 18, 175], ["Свинина ошийок", 12, 225]] };
  plan[10] = { daysAgo: 45, supplier: "veg1", restaurant: restByName.get("La Liguria")!, forced: [["Картопля", 50, 18], ["Помідори", 15, 72], ["Цибуля ріпчаста", 20, 16]] };
  plan[22] = { daysAgo: 12, supplier: "veg1", restaurant: restByName.get("Kinkao")!, forced: [["Картопля", 40, 21], ["Помідори", 12, 68], ["Цибуля ріпчаста", 25, 16]] };
  plan[23] = { daysAgo: 10, supplier: "veg2", restaurant: restByName.get("Kaliba House")!, forced: [["Картопля", 30, 24], ["Помідори", 10, 82]] };
  plan.sort((a, b) => b.daysAgo - a.daysAgo);

  for (const [idx, p] of plan.entries()) {
    const date = isoDaysAgo(Math.round(p.daysAgo));
    const sup = SUPPLIERS.find((s) => s.key === p.supplier)!;
    let lines: [string, number, number][];
    if (p.forced) {
      lines = p.forced;
    } else {
      const pool = PRODUCTS.filter((x) => sup.cats.includes(x[1]) && x[0] !== "Філе куряче охолоджене");
      const n = Math.min(pool.length, 3 + Math.floor(rand() * 4));
      const chosen = [...pool].sort(() => rand() - 0.5).slice(0, n);
      lines = chosen.map(([name, , unit, base]) => {
        const age = p.daysAgo / 90; // ціни поступово зростають (інфляція) + шум
        const factor = 1 + (1 - age) * 0.1 + (supplierFactor[p.supplier] ?? 0) + (rand() - 0.5) * 0.08;
        const price = base < 10 ? Math.round(base * factor * 10) / 10 : Math.round(base * factor * 2) / 2;
        const qty = unit === "шт" || unit === "пл" || unit === "уп" ? 6 + Math.floor(rand() * 40) : Math.round((2 + rand() * 25) * 10) / 10;
        return [name, qty, price];
      });
    }
    let total = new Decimal(0);
    const items = lines.map(([name, qty, price]) => {
      const lt = new Decimal(qty).times(price).toDecimalPlaces(2);
      total = total.plus(lt);
      const def = PRODUCTS.find((x) => x[0] === name)!;
      // частина позицій — російськими назвами постачальника (демонструє аліаси)
      const nameRaw = def[4] && rand() > 0.5 ? def[4] : name;
      return { name_raw: nameRaw, product_id: prodByName.get(name), quantity: String(qty), unit: def[2], unit_price: String(price), line_total: lt.toFixed(2), vat_rate: "20" };
    });
    const vat = total.div(6).toDecimalPlaces(2);
    const { data: inv, error: invErr } = await owner.from("invoices").insert({
      organization_id: orgId, restaurant_id: p.restaurant, uploaded_by: userIds.owner, status: "uploaded",
      idempotency_key: `demo-${idx}`,
    }).select("id").single();
    if (invErr || !inv) throw new Error(invErr?.message);
    await admin.from("invoices").update({ status: "pending_review", ai_provider: "demo", is_demo_recognition: true }).eq("id", inv.id);
    const { error: cErr } = await owner.rpc("confirm_invoice", {
      p_invoice_id: inv.id,
      p_expected_version: null,
      p_data: {
        supplier: { name: sup.name, edrpou: sup.edrpou },
        invoice_number: `TEST-${String(1000 + idx)}`,
        invoice_date: date,
        subtotal: total.minus(vat).toFixed(2),
        vat_amount: vat.toFixed(2),
        total_amount: total.toFixed(2),
        vat_rate: "20",
        prices_include_vat: true,
        due_date: isoDaysAgo(Math.round(p.daysAgo) - 14),
        review_comment: "Тестова накладна",
        math_issues: [],
        items,
      },
    });
    if (cErr) throw new Error(`confirm demo invoice ${idx}: ${cErr.message}`);
    invoicesMeta.push({ id: inv.id, total, date, idx });
  }

  log("Creating demo payments (paid / partial / unpaid)");
  for (const m of invoicesMeta) {
    const recent = m.idx >= 24;
    const mode = recent ? (m.idx % 2 === 0 ? "partial" : "none") : m.idx % 3 === 0 ? "partial" : m.idx % 3 === 1 ? "full" : m.idx % 5 === 0 ? "none" : "full";
    if (mode === "none") continue;
    if (mode === "full") {
      await owner.from("payments").insert({ organization_id: orgId, invoice_id: m.id, amount: m.total.toFixed(2), paid_at: m.date, method: "bank", created_by: userIds.owner, comment: "Тестова оплата", idempotency_key: `demo-pay-${m.idx}` });
    } else {
      const first = m.total.times(0.4).toDecimalPlaces(2);
      await owner.from("payments").insert({ organization_id: orgId, invoice_id: m.id, amount: first.toFixed(2), paid_at: m.date, method: "bank", created_by: userIds.owner, comment: "Тестова часткова оплата", idempotency_key: `demo-pay-${m.idx}-1` });
      if (m.idx % 2 === 1) {
        const second = m.total.times(0.3).toDecimalPlaces(2);
        await owner.from("payments").insert({ organization_id: orgId, invoice_id: m.id, amount: second.toFixed(2), paid_at: m.date, method: "cash", created_by: userIds.owner, comment: "Тестова друга оплата", idempotency_key: `demo-pay-${m.idx}-2` });
      }
    }
  }

  log("Creating non-confirmed demo invoices (review / needs fix / error)");
  const f = (value: string | null, confidence = 0.95) => ({ value, confidence });
  const mkExtraction = (sup: (typeof SUPPLIERS)[number], number: string, lines: [string, string, string, string, string, number][], total: string, subtotal: string, vat: string) => ({
    document_type: "invoice", language: "ru", handwritten: false,
    supplier_legal_type: { value: null, confidence: 0 },
    supplier_iban: f(null, 0),
    recipient_legal_type: { value: null, confidence: 0 },
    recipient_name: f(null, 0),
    recipient_edrpou: f(null, 0),
    supplier_name: f(sup.name), supplier_edrpou: f(sup.edrpou, 0.9), invoice_number: f(number, 0.9), invoice_date: f(isoDaysAgo(1), 0.9),
    subtotal: f(subtotal, 0.9), vat_amount: f(vat, 0.9), total_amount: f(total, 0.95), vat_rate: f("20", 0.9),
    prices_include_vat: { value: true, confidence: 0.8 },
    items: lines.map(([name, qty, unit, price, lt, conf]) => ({ name: f(name, conf), quantity: f(qty), unit: f(unit), unit_price: f(price, conf), line_total: f(lt), vat_rate: f("20", 0.8), package_size: f(null, 0), package_unit: f(null, 0) })),
    doubts: ["ТЕСТ: приклад зауваження ІІ — перевірте ціну в рядку 2"], overall_confidence: 0.82,
  });
  const chefRest = restByName.get("Happy Grill Bar")!;
  const pending = [
    { status: "pending_review", sup: SUPPLIERS[0], number: "TEST-2001", lines: [["Филе куриное охлажденное", "15", "кг", "182.00", "2730.00", 0.93], ["Стегно куряче", "10", "кг", "126.50", "1265.00", 0.64]] as [string, string, string, string, string, number][], total: "3995.00", subtotal: "3329.17", vat: "665.83", issues: [] as unknown[] },
    { status: "needs_fix", sup: SUPPLIERS[2], number: "TEST-2002", lines: [["Картофель", "30", "кг", "22.00", "660.00", 0.95], ["Морковь", "10", "кг", "19.00", "200.00", 0.55]] as [string, string, string, string, string, number][], total: "860.00", subtotal: "716.67", vat: "143.33", issues: [{ code: "line_total_mismatch", line: 2, expected: "190.00", actual: "200.00" }] },
  ];
  for (const [i, p] of pending.entries()) {
    const { data: inv } = await owner.from("invoices").insert({ organization_id: orgId, restaurant_id: chefRest, uploaded_by: userIds.owner, status: "uploaded", idempotency_key: `demo-pending-${i}` }).select("id").single();
    const extraction = mkExtraction(p.sup, p.number, p.lines, p.total, p.subtotal, p.vat);
    const matches = p.lines.map((l, j) => {
      const def = PRODUCTS.find((x) => x[4] === l[0] || x[0] === l[0]);
      const pid = def ? prodByName.get(def[0]) ?? null : null;
      return { line: j + 1, product_id: pid, source: pid ? "alias" : null, confidence: pid ? 1 : 0, candidates: pid ? [{ id: pid, name: def![0], unit: def![2] }] : [] };
    });
    await admin.from("invoices").update({
      status: p.status, recognition: { extraction, matches, demo: true, supplier_id: supByKey.get(p.sup.key) },
      recognition_confidence: "0.820", ai_provider: "demo", ai_model: "demo", is_demo_recognition: true, math_issues: p.issues,
      invoice_number: p.number, invoice_date: isoDaysAgo(1), supplier_name_raw: p.sup.name, supplier_edrpou_raw: p.sup.edrpou,
      supplier_id: supByKey.get(p.sup.key), total_amount: p.total, subtotal: p.subtotal, vat_amount: p.vat,
    }).eq("id", inv!.id);
  }
  const { data: errInv } = await owner.from("invoices").insert({ organization_id: orgId, restaurant_id: restByName.get("Kinkao"), uploaded_by: userIds.owner, status: "uploaded", idempotency_key: "demo-error" }).select("id").single();
  await admin.from("invoices").update({ status: "recognition_error", recognition_error: "unreadable" }).eq("id", errInv!.id);

  await owner.auth.signOut();
  log("Demo data ready");
  return { organizationId: orgId, created: true };
}
