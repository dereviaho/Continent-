import { z } from "zod";
import Decimal from "decimal.js";
import { validInvoiceExportDay } from "./invoice-export-date";

export const ACCOUNTING_VENUE = {id:"accounting",name:"Бухгалтерія"} as const;
export const ACCOUNTING_ROWS = Array.from({length:10},(_,i)=>({key:"accounting_entry_"+(i+1),label:"Внесення "+(i+1)}));
export const ACCOUNTING_TOTAL_ROW = {key:"accounting_total",label:"Всього бухгалтерія",kind:"total"} as const;
export const isAccountingEntry=(key:string)=>ACCOUNTING_ROWS.some(row=>row.key===key);
export const isAccountingCollection=(name:string)=>name===ACCOUNTING_VENUE.name;
export const isCommentedCollectionRow=(key:string)=>isExtraExpense(key)||isAccountingEntry(key);
export function accountingCollectionAccess(role:string, access:{view:boolean;edit:boolean}) {
  return role!=="restaurant_admin"&&role!=="market_buyer"?access:{view:false,edit:false};
}
export function accountingCollectionTotal(amounts:Record<string,string>){
  let sum=new Decimal(0),entered=false;
  for(const row of ACCOUNTING_ROWS){
    if(!amounts[row.key]?.trim())continue;
    const parsed=amountSchema.safeParse(amounts[row.key]);
    if(!parsed.success)return undefined;
    entered=true;sum=sum.plus(parsed.data);
  }
  return entered?sum.toFixed(2):undefined;
}
export const EXTRA_EXPENSE_ROWS = [
  {key:"extra_expense_1",label:"Додаткова витрата 1"},
  {key:"extra_expense_2",label:"Додаткова витрата 2"},
  {key:"extra_expense_3",label:"Додаткова витрата 3"},
  {key:"extra_expense_4",label:"Додаткова витрата 4"},
] as const;
export const EXTRA_EXPENSE_KEYS = EXTRA_EXPENSE_ROWS.map(row=>row.key);
export function isExtraExpense(key:string) {
  return EXTRA_EXPENSE_KEYS.some(k=>k===key);
}
export const expenseCommentsSchema = z.record(z.string(),z.string().trim().max(500)).refine(v=>Object.keys(v).every(isExtraExpense));
export type ExpenseComments = z.infer<typeof expenseCommentsSchema>;

// Order and wording follow the visible rows of the submitted reference sheet.
// Only the owner-approved deductions are used in the calculated totals.
export const COLLECTION_ROWS = [
  { key: "turnover", label: "Виторг" },
  { key: "channel_subtotal", label: "", kind: "subtotal", accessibleLabel: "Банкети" },
  { key: "turnover_without_banquets", label: "Виторг за мінусом банкетів", kind: "subtotal" },
  { key: "service", label: "Обслуговування" },
  { key: "turnover_subtotal", label: "Всього", kind: "subtotal", accessibleLabel: "Всього після обслуговування" },
  { key: "minibar", label: "Міні бар" },
  { key: "staff_menu", label: "Штат меню" },
  { key: "things", label: "Речі" },
  { key: "hotel", label: "Готель" },
  { key: "house_rent", label: "Оренда будиночків" },
  { key: "generator_rent", label: "Оренда генераторів" },
  { key: "zoo_extra", label: "Додатково ЗОО" },
  { key: "used_oil", label: "Відпрацьована олія" },
  { key: "projector_rent", label: "Оренда проектора" },
  { key: "sauna", label: "Сауна" },
  { key: "broken_dishes", label: "Бій посуду" },
  { key: "cork_fee", label: "Корк-фі" },
  { key: "card_tov", label: "К/к ТОВ" },
  { key: "card_fop", label: "К/к ФОП" },
  { key: "vlad_office", label: "Влад офіс" },
  { key: "mono_tov", label: "Моно ТОВ" },
  { key: "mono_fop", label: "Моно ФОП" },
  { key: "bank_tov", label: "Б/н ТОВ" },
  { key: "bank_fop", label: "Б/н ФОП" },
  { key: "cash_tov", label: "Гот ТОВ" },
  { key: "cash_fop", label: "Гот ФОП" },
  { key: "bolt", label: "Б/н Болт" },
  { key: "glovo", label: "Б/н Глово" },
  { key: "music", label: "Музична програма" },
  { key: "dj", label: "Діджей" },
  { key: "blogger", label: "Блогер" },
  { key: "nanny", label: "Няня" },
  { key: "taxi", label: "Таксі" },
  { key: "gardener", label: "Садівник" },
  { key: "freelance_worker", label: "Фріланс працівник" },
  { key: "freelance_waiter", label: "Фріланс офіціант" },
  { key: "purchase", label: "Закупка" },
  { key: "household_purchase", label: "Госптовари" },
  { key: "hookah", label: "Кальянник" },
  ...EXTRA_EXPENSE_ROWS,
  { key: "block4_subtotal", label: "Всього витрати блоку 4", kind: "subtotal" },
  { key: "total", label: "Всього", kind: "total" },
  { key: "collected", label: "Итого", kind: "total" },
  { key: "cash_handed_over", label: "Здана готівка в інкасацію", kind: "total" },
] as const;

export const COLLECTION_BLOCKS = [
  { title: "Блок 1 · Виторг", keys: ["turnover", "channel_subtotal", "turnover_without_banquets", "service", "turnover_subtotal"] },
  { title: "Блок 2 · Додаткові статті", keys: ["minibar", "staff_menu", "things", "hotel", "house_rent", "generator_rent", "zoo_extra", "used_oil", "projector_rent", "sauna", "broken_dishes", "cork_fee"] },
  { title: "Блок 3 · Оплати", keys: ["card_tov", "card_fop", "vlad_office", "mono_tov", "mono_fop", "bank_tov", "bank_fop", "cash_tov", "cash_fop", "bolt", "glovo"] },
  { title: "Блок 4 · Витрати", keys: ["music", "dj", "blogger", "nanny", "taxi", "gardener", "freelance_worker", "freelance_waiter", "purchase", "household_purchase", "hookah", ...EXTRA_EXPENSE_KEYS, "block4_subtotal"] },
  { title: "Блок 6 · Підсумки", keys: ["total", "collected", "cash_handed_over"] },
] as const;

export function collectionBlockIndex(key: string) {
  return COLLECTION_BLOCKS.findIndex(block => block.keys.some(k => k === key));
}

/** Headings follow the first applicable row in each restaurant-specific block. */
export function collectionBlockHeading(key: string, restaurantNames: string[]) {
  if(key===ACCOUNTING_ROWS[0].key&&restaurantNames.some(isAccountingCollection))return "Бухгалтерія · Внесення коштів";
  if (!restaurantNames.length || restaurantNames.every(name=>isCanteenCollection(name)||isAccountingCollection(name))) return undefined;
  const block = COLLECTION_BLOCKS[collectionBlockIndex(key)];
  return block && block.keys.find(k => restaurantNames.some(name => !isCanteenCollection(name) && collectionRowAppliesTo(k,name))) === key ? block.title : undefined;
}

// The canteen uses a distinct cash register layout; never infer a cash register
// from the historical legal-entity payment fields.
export const CANTEEN_EXPENSE_ROWS = [
  { key: "canteen_purchase_kitchen", label: "закупка кухня" },
  { key: "canteen_purchase_ve", label: "закупка В.Є." },
  { key: "canteen_freelance_staff", label: "фриланс персонал" },
  { key: "canteen_stationery", label: "канцтовары" },
  { key: "canteen_cartridge_refill", label: "заправка картриджа" },
  { key: "canteen_household_purchase", label: "закупка хозтовары" },
] as const;
export const CANTEEN_EXPENSE_KEYS = CANTEEN_EXPENSE_ROWS.map(row => row.key);
export const CANTEEN_ROWS = [
  { key: "turnover", label: "Выторг" },
  { key: "canteen_cash_1", label: "Наличные касса 1" },
  { key: "canteen_cash_2", label: "Наличные касса 2" },
  { key: "canteen_card_1", label: "К/К касса 1" },
  { key: "canteen_card_2", label: "К/К касса 2" },
  { key: "used_oil", label: "Масло" },
  { key: "vlad_office", label: "Влад офіс" },
  { key: "glovo", label: "Глово Б/н" },
  { key: "bolt", label: "Болт Б/н" },
  ...CANTEEN_EXPENSE_ROWS,
  { key: "canteen_kitchen_morning", label: "Утро счётчик кухня" },
  { key: "canteen_kitchen_evening", label: "Вечер счётчик кухня" },
  { key: "canteen_corridor_morning", label: "Утро счётчик коридор" },
  { key: "canteen_corridor_evening", label: "Вечер счётчик коридор" },
  { key: "total", label: "Всього", kind: "total" },
] as const;
type CollectionRow = typeof COLLECTION_ROWS[number] | typeof CANTEEN_ROWS[number] | typeof ACCOUNTING_ROWS[number] | typeof ACCOUNTING_TOTAL_ROW;
const CANTEEN_KEYS = new Set<string>(CANTEEN_ROWS.map(row=>row.key));
export const CANTEEN_ONLY_KEYS = ["canteen_cash_1","canteen_cash_2","canteen_card_1","canteen_card_2","canteen_counter","canteen_kitchen_morning","canteen_kitchen_evening","canteen_corridor_morning","canteen_corridor_evening","vlad_office",...CANTEEN_EXPENSE_KEYS] as const;
export const CANTEEN_TURNOVER_ROWS = ["canteen_cash_1","canteen_cash_2","canteen_card_1","canteen_card_2","used_oil","vlad_office","glovo","bolt"] as const;
export const CANTEEN_DEDUCTIONS = ["canteen_card_1","canteen_card_2","vlad_office","glovo","bolt",...CANTEEN_EXPENSE_KEYS] as const;

// Keep old keys valid so historical reports cannot be lost by the new form.
const LEGACY_ROWS = [
  { key: "expenses", label: "Витрати" },
  { key: "canteen_counter", label: "Счётчик (попередній)" },
  { key: "cash_issued_yb", label: "Видача грошей ЮБ" },
  { key: "mono_tov_hall2", label: "МОНО ТОВ 2-й зал" },
  { key: "mono_fop_hall2", label: "МОНО ФОП 2-й зал" },
  { key: "group_ab", label: "а+в", kind: "heading" },
  { key: "ab_50", label: "50" },
  { key: "ab_balance", label: "залишок" },
  { key: "group_kolyba", label: "Готельний комплекс Колиба", kind: "heading" },
  { key: "kolyba_1", label: "1" },
  { key: "kolyba_balance", label: "залишок" },
  { key: "group_rancho", label: "Ранчо Ель Гаучо", kind: "heading" },
  { key: "rancho_20", label: "20" },
  { key: "rancho_35", label: "35" },
  { key: "rancho_balance", label: "залишок" },
  { key: "allocation_20", label: "20" },
  { key: "allocation_40pct", label: "40%" },
  { key: "allocation_50_01_35", label: "50+01+35" },
  { key: "allocation_balance", label: "залишок" },
  { key: "final_balance", label: "остаток" },
  { key: "final_subtotal", label: "", kind: "subtotal", accessibleLabel: "Підсумок нижнього блоку" },
  { key: "final_total", label: "", kind: "total", accessibleLabel: "Останній підсумок" },
] as const;

export const COLLECTION_KEYS = [...new Set([...COLLECTION_ROWS, ...CANTEEN_ROWS, ...LEGACY_ROWS].filter(row => row.key !== "block4_subtotal" && row.key !== "turnover_without_banquets" && !("kind" in row && row.kind === "heading")).map(row => row.key))];
export const COLLECTION_KEY_SET = new Set<string>(COLLECTION_KEYS);
export type CollectionAmounts = Record<string, string>;
export function collectionPermissions(role: string, grant: {can_edit:boolean}|null) {
  const full=role==="owner"||role==="restaurant_admin";
  return {view:full||Boolean(grant&&(role==="accountant"||role==="hr_editor"||role==="collection_editor")),edit:full||Boolean(grant?.can_edit&&(role==="accountant"||role==="hr_editor"||role==="collection_editor"))};
}
const LIMITED_RESTAURANTS = new Set(["happygrill","happygrillbar","kinkao","хеппігрільбар","хеппигрильбар","кінкао","кинкао"]);
const NO_HOOKAH = new Set(["kinkao","кінкао","кинкао","kolybahause","kolybahouse","колиба","колибахаус","ranchoelgaucho","ранчоельгаучо","ранчоэльгаучо"]);
const nameKey = (name: string) => name.toLocaleLowerCase("uk").replace(/[^\p{L}\p{N}]/gu,"");
const limitedRows = new Set<string>(["minibar", "hotel", "house_rent", "sauna", "nanny"]);
export const isCanteenCollection = (restaurantName:string) => ["їдальня1","їдальняномер1","столовая1","столоваяномер1"].includes(nameKey(restaurantName));
/** The default Continent report must never include the independent canteen. */
export function collectionReportRestaurants<T extends {name:string}>(restaurants:T[], individual:boolean):T[] {
  return individual ? restaurants : restaurants.filter(r=>!isCanteenCollection(r.name));
}
export function collectionRowAppliesTo(key: string, restaurantName: string) {
  if(isAccountingCollection(restaurantName))return isAccountingEntry(key)||key===ACCOUNTING_TOTAL_ROW.key;
  if(isAccountingEntry(key)||key===ACCOUNTING_TOTAL_ROW.key)return false;
  if (isCanteenCollection(restaurantName)) return CANTEEN_KEYS.has(key) || key==="canteen_counter";
  if (CANTEEN_ONLY_KEYS.some(k=>k===key)) return false;
  if (limitedRows.has(key) && LIMITED_RESTAURANTS.has(nameKey(restaurantName))) return false;
  if (key === "hookah" && NO_HOOKAH.has(nameKey(restaurantName))) return false;
  return true;
}
export function collectionRowsFor(restaurantNames: string[]) {
  if (restaurantNames.length && restaurantNames.every(isCanteenCollection)) return [...CANTEEN_ROWS];
  if (restaurantNames.length && restaurantNames.every(isAccountingCollection)) return [...ACCOUNTING_ROWS,ACCOUNTING_TOTAL_ROW];
  const rows:CollectionRow[] = COLLECTION_ROWS.filter(row => restaurantNames.some(name => collectionRowAppliesTo(row.key, name)));
  if (restaurantNames.some(isCanteenCollection)) {
    // In a network report, keep the other restaurants' order; canteen-specific
    // cells occupy separate rows and remain blank in other columns.
    const extra = CANTEEN_ROWS.filter(row=>!rows.some(existing=>existing.key===row.key));
    rows.splice(rows.findIndex(row=>row.key==="glovo")+1,0,...extra);
  }
  if(restaurantNames.some(isAccountingCollection))rows.push(...ACCOUNTING_ROWS,ACCOUNTING_TOTAL_ROW);
  return rows;
}


const normalizeAmount = (value: string) => value.trim().replace(/\s/g, "").replace(",", ".");
export const amountSchema = z.string().transform(normalizeAmount).refine(v => /^-?\d{1,12}(\.\d{1,2})?$/.test(v));
export const COLLECTION_DEDUCTIONS = ["cash_tov", "cash_fop", "card_tov", "card_fop", "vlad_office", "mono_tov", "mono_fop", "bank_tov", "bank_fop", "bolt", "glovo", "nanny", "gardener", "freelance_worker", "freelance_waiter", "music", "taxi", "purchase", "household_purchase", "blogger", "dj", "hookah", ...EXTRA_EXPENSE_KEYS] as const;
export function isCalculatedCollectionRow(key: string, restaurantName = "") {
  return key === "turnover_without_banquets" || key === "block4_subtotal" || key === "turnover_subtotal" || key === "total" || key === "collected" || (key === "turnover" && isCanteenCollection(restaurantName));
}

/** Preserve all independent amounts, and derive totals only from applicable rows.
 * Blank deductions contribute zero; a blank turnover does not become a zero turnover.
 * Invalid live input suppresses the calculation rather than displaying misleading money.
 */
export function collectionAmountsWithTotals(amounts: CollectionAmounts, restaurantName: string, banquets: BanquetPrepayment[] = [], reportDate = ""): CollectionAmounts {
  const result = {...amounts};
  delete result.turnover_without_banquets;
  delete result.turnover_subtotal;
  delete result.total;
  delete result.collected;
  if (isCanteenCollection(restaurantName)) {
    // Turnover is derived from the eight payment/income rows, not supplied by
    // the client. Meter readings and any historical unrelated fields are ignored.
    delete result.turnover;
    let gross = new Decimal(0);
    let deductions = new Decimal(0);
    let hasIncome = false;
    for (const key of CANTEEN_TURNOVER_ROWS) {
      const raw = amounts[key];
      if (!raw?.trim()) continue;
      const parsed = amountSchema.safeParse(raw);
      if (!parsed.success) return result;
      hasIncome = true;
      gross = gross.plus(parsed.data);
      if (CANTEEN_DEDUCTIONS.some(deduction => deduction === key)) deductions = deductions.plus(parsed.data);
    }
    if (!hasIncome) return result;
    result.turnover = gross.toFixed(2);
    for (const key of CANTEEN_EXPENSE_KEYS) {
      const raw = amounts[key];
      if (!raw?.trim()) continue;
      const parsed = amountSchema.safeParse(raw);
      if (!parsed.success) return result;
      deductions = deductions.plus(parsed.data);
    }
    result.total = gross.minus(deductions).toFixed(2);
    return result;
  }
  const netTurnover = turnoverWithoutBanquets(amounts,banquets,reportDate);
  const parsedService = amountSchema.safeParse(amounts.service?.trim() ? amounts.service : "0");
  if (netTurnover !== undefined && parsedService.success) {
    result.turnover_subtotal = new Decimal(netTurnover).minus(parsedService.data).toFixed(2);
  }
  let deductions = new Decimal(0);
  for (const key of COLLECTION_DEDUCTIONS) {
    if (!collectionRowAppliesTo(key, restaurantName)) continue;
    const value = amounts[key];
    if (value === undefined || !value.trim()) continue;
    const parsed = amountSchema.safeParse(value);
    if (!parsed.success) return result;
    deductions = deductions.plus(parsed.data);
  }
  if (result.turnover_subtotal !== undefined) result.total = new Decimal(result.turnover_subtotal).minus(deductions).toFixed(2);
  if (result.total !== undefined) result.collected = result.total;
  return result;
}

/** Display-only subtotal; never persisted or subtracted a second time. */
export function collectionAmountsForDisplay(amounts: CollectionAmounts, restaurantName: string, banquets: BanquetPrepayment[] = [], reportDate = ""): CollectionAmounts {
  if(isAccountingCollection(restaurantName)){const total=accountingCollectionTotal(amounts);return {...amounts,...(total===undefined?{}:{accounting_total:total})};}
  const result = collectionAmountsWithTotals(amounts, restaurantName,banquets,reportDate);
  if (isCanteenCollection(restaurantName)) return result;
  const netTurnover=turnoverWithoutBanquets(amounts,banquets,reportDate);
  if(netTurnover!==undefined)result.turnover_without_banquets=netTurnover;
  let subtotal = new Decimal(0);
  let entered = false;
  for (const key of COLLECTION_BLOCKS[3].keys) {
    if (key === "block4_subtotal" || !collectionRowAppliesTo(key, restaurantName)) continue;
    const raw = amounts[key];
    if (!raw?.trim()) continue;
    const parsed = amountSchema.safeParse(raw);
    if (!parsed.success) return result;
    entered = true;
    subtotal = subtotal.plus(parsed.data);
  }
  if (entered) result.block4_subtotal = subtotal.toFixed(2);
  return result;
}

export const BANQUET_KINDS = ["future","current","cash","card_mono"] as const;
export type BanquetKind = typeof BANQUET_KINDS[number];
export const BANQUET_LABELS = {
  future: "Передоплата за банкет на майбутні місяці",
  current: "Передоплата за банкет на цей місяць",
  cash: "Банкет (нал)",
  card_mono: "Банкет (к/к і МОНО)",
  legacy: "Передоплата за банкет (попередній запис)",
} as const;
export const banquetPrepaymentSchema = z.object({
  kind: z.enum(BANQUET_KINDS).optional(),
  amount: amountSchema.refine(v => Number(v) > 0),
  banquetDate: z.string().refine(v => v === "" || validInvoiceExportDay(v)),
  note: z.string().trim().max(500),
}).strict();
export type BanquetPrepayment = z.infer<typeof banquetPrepaymentSchema>;
/** Older records have no type: classify only when their date establishes the month. */
export function banquetKind(entry: BanquetPrepayment, reportDate: string): BanquetKind | "legacy" {
  if (entry.kind) return entry.kind;
  if (!entry.banquetDate || !reportDate) return "legacy";
  const month=entry.banquetDate.slice(0,7), reportMonth=reportDate.slice(0,7);
  return month>reportMonth?"future":month===reportMonth?"current":"legacy";
}
export function turnoverWithoutBanquets(amounts: CollectionAmounts, banquets: BanquetPrepayment[], reportDate: string) {
  const turnover=amountSchema.safeParse(amounts.turnover??"");
  if(!turnover.success)return undefined;
  let result=new Decimal(turnover.data);
  for(const entry of banquets){
    const kind=banquetKind(entry,reportDate);
    if(kind!=="future"&&kind!=="cash"&&kind!=="card_mono")continue;
    if(!entry.amount.trim())continue;
    const parsed=amountSchema.safeParse(entry.amount);
    if(!parsed.success||new Decimal(parsed.data).lt(0))return undefined;
    result=result.minus(parsed.data);
  }
  return result.toFixed(2);
}
export function banquetReportRows(entries: BanquetPrepayment[][], reportDate: string) {
  return ([...BANQUET_KINDS,"legacy"] as const).flatMap(kind=>{
    const groups=entries.map(list=>list.filter(entry=>banquetKind(entry,reportDate)===kind));
    const count=Math.max(kind==="legacy"?0:1,...groups.map(group=>group.length));
    return Array.from({length:count},(_,i)=>({
      label:BANQUET_LABELS[kind]+(count>1?" "+(i+1):""),
      entries:groups.map(group=>group[i]),
    }));
  });
}
export const MAX_BANQUET_PREPAYMENTS = 50;
export const collectionSchema = z.object({
  restaurantId: z.string().uuid(),
  reportDate: z.string().refine(validInvoiceExportDay),
  version: z.number().int().min(1).max(2147483646).nullable(),
  amounts: z.record(z.string(), amountSchema).refine(v => Object.keys(v).every(k => COLLECTION_KEY_SET.has(k))),
  note: z.string().trim().max(1000),
  expenseComments: expenseCommentsSchema.optional(),
  banquetPrepayments: z.array(banquetPrepaymentSchema).max(MAX_BANQUET_PREPAYMENTS).optional(),
}).strict();
export type CollectionReport = { restaurant_id: string; report_date: string; amounts: CollectionAmounts; note: string; expense_comments?: ExpenseComments; banquet_prepayments: BanquetPrepayment[]; version: number; updated_at: string };
export function collectionCell(row: CollectionRow) {
  return "accessibleLabel" in row ? row.accessibleLabel : row.label;
}

export const accountingReportSchema=z.object({
  reportDate:z.string().refine(validInvoiceExportDay),
  version:z.number().int().min(1).max(2147483646).nullable(),
  amounts:z.record(z.string(),amountSchema).refine(v=>Object.keys(v).every(isAccountingEntry)),
  comments:z.record(z.string(),z.string().trim().max(500)).refine(v=>Object.keys(v).every(isAccountingEntry)),
}).strict();
export type AccountingReport = {report_date:string;amounts:Record<string,string>;comments:Record<string,string>;version:number;updated_at:string};
export function asAccountingCollection(report:AccountingReport):CollectionReport {
  return {restaurant_id:ACCOUNTING_VENUE.id,report_date:report.report_date,amounts:report.amounts,expense_comments:report.comments,note:"",banquet_prepayments:[],version:report.version,updated_at:report.updated_at};
}
