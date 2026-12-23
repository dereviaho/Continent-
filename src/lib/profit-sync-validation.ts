import Decimal from "decimal.js";

export type MoneyValue = string | number | null;
export interface SyncSourceLine {
  line_no: number; name_raw: string; profit_code: string | null; profit_code_set: boolean; catalogue_name?: string;
  quantity: MoneyValue; unit: string; unit_price: MoneyValue; line_total: MoneyValue;
  discount_amount: MoneyValue; discount_percent: MoneyValue; vat_rate: MoneyValue;
}
export interface SyncSourceInvoice {
  invoice_number: string | null; invoice_date: string | null; supplier_name_raw: string | null;
  supplier_edrpou_raw: string | null; recipient_name: string | null; recipient_edrpou: string | null;
  total_amount: MoneyValue; subtotal: MoneyValue; vat_amount: MoneyValue; vat_rate: MoneyValue;
  discount_amount: MoneyValue; discount_percent: MoneyValue;
}
export interface LocalProduct { code: string; name: string; unit: string; tax: number }
export interface PreparedLine { line: number; code: string; name: string; qty: string; unit: string; price: string; total: string; tax: number }
export class ProfitReview extends Error {}
const fail = (message: string): never => { throw new ProfitReview(message); };
const money = (n: MoneyValue, field: string): Decimal => {
  if (n == null) return fail(field + ": не зазначено.");
  try { const d = new Decimal(n); if (!d.isFinite()) return fail(field + ": некоректне значення."); return d; } catch { return fail(field + ": некоректне значення."); }
};
export const normalizeNumber = (n: string | null | undefined) => (n ?? "").normalize("NFKC").toLocaleLowerCase("uk").replace(/[^\p{L}\p{N}]/gu, "");
export const normalizeReceiptNumber = (n: string | null | undefined) => normalizeNumber(n).replace(/[авекмнорстухі]/g,c=>"abekmhopctyxi"["авекмнорстухі".indexOf(c)]);
export const canonicalUnit = (u: string) => {
  const s = u.trim().toLocaleLowerCase("uk").replace(/\.$/, "");
  if (["кг","kg"].includes(s)) return "кг";
  if (["л","лтр","l","ltr","літр","литр"].includes(s)) return "л";
  if (["шт","штука","pc","pcs"].includes(s)) return "шт";
  if (["пл","пляшка","бут","бутылка","bottle"].includes(s)) return "пл";
  return null;
};
const tokens = (s: string) => s.normalize("NFKC").toLocaleLowerCase("uk").replace(/[^\p{L}\p{N}]+/gu," ").trim().split(/\s+/).filter(x => x && !["тов","фоп","тзов","пп","товариство","з","обмеженою","відповідальністю","фізична","особа","підприємець","ресторан"].includes(x));
export function samePartyName(source: string, target: string) {
  const a=tokens(source), b=tokens(target);
  if (!a.length || !b.length || a.includes("ф2") !== b.includes("ф2")) return false;
  // No fuzzy matching. A known legal-entity name may be abbreviated with initials.
  const matches=(x: string,y: string) => x===y || (x.length===1 && y.startsWith(x)) || (y.length===1&&x.startsWith(y));
  return a.every(x=>b.some(y=>matches(x,y))) && b.every(y=>a.some(x=>matches(x,y)));
}
export function validateNoVat(inv: SyncSourceInvoice, items: SyncSourceLine[], local: LocalProduct[]) {
  if (!inv.invoice_number || !normalizeNumber(inv.invoice_number) || !inv.invoice_date) fail("Номер або дата відсутні.");
  if (!inv.supplier_name_raw || !inv.recipient_name) fail("Не вказано постачальника або юридичного одержувача.");
  if (inv.vat_amount == null) fail("Потрібно явно зазначити ПДВ: 0, якщо без ПДВ.");
  if (!money(inv.vat_amount,"ПДВ").isZero() || (inv.vat_rate!=null && !money(inv.vat_rate,"Ставка ПДВ").isZero())) fail("Накладна з ПДВ: потрібен узгоджений режим Profit.");
  if ((inv.discount_amount!=null && !money(inv.discount_amount,"Знижка").isZero()) || (inv.discount_percent!=null && !money(inv.discount_percent,"Знижка").isZero())) fail("Знижку документа потрібно окремо звірити.");
  if (!items.length || items.length > 500) fail("Відсутні товарні рядки або перевищено ліміт.");
  const prepared: PreparedLine[]=[];
  for (const [idx,item] of items.entries()) {
    if (item.line_no!==idx+1 || !item.name_raw.trim() || !item.profit_code || !/^[0-9]+$/.test(item.profit_code)) fail("Рядок "+(idx+1)+": товар або код Profit відсутній.");
    const candidates=local.filter(p=>p.code===item.profit_code);
    if (candidates.length!==1 || !candidates[0].name.trim()) fail("Рядок "+(idx+1)+": код або назва в локальному довіднику Profit не знайдені.");
    const p=candidates[0];
    if (!item.catalogue_name || normalizeNumber(item.catalogue_name)!==normalizeNumber(p.name)) fail("Рядок "+(idx+1)+": назва локального товару не відповідає довіднику Continent.");
    if (!canonicalUnit(item.unit) || canonicalUnit(item.unit)!==canonicalUnit(p.unit)) fail("Рядок "+(idx+1)+": одиниця "+item.unit+" не відповідає Profit ("+p.unit.trim()+").");
    if ((item.discount_amount!=null&&!money(item.discount_amount,"Знижка").isZero())||(item.discount_percent!=null&&!money(item.discount_percent,"Знижка").isZero())) fail("Рядок "+(idx+1)+": звірити знижку.");
    if (item.vat_rate!=null&&!money(item.vat_rate,"ПДВ рядка").isZero()) fail("Рядок "+(idx+1)+": ПДВ не відповідає накладній без ПДВ.");
    const q=money(item.quantity,"Кількість"), price=money(item.unit_price,"Ціна"), total=money(item.line_total,"Сума");
    if (q.lte(0)||price.lt(0)||total.lt(0)||!q.times(price).toDecimalPlaces(2).eq(total)) fail("Рядок "+(idx+1)+": кількість × ціна не дорівнює сумі.");
    prepared.push({line:idx+1,code:p.code,name:p.name.trim(),qty:q.toString(),unit:p.unit.trim(),price:price.toString(),total:total.toFixed(2),tax:p.tax});
  }
  const total=money(inv.total_amount,"Сума накладної");
  if (!prepared.reduce((a,l)=>a.plus(l.total),new Decimal(0)).eq(total) || (inv.subtotal!=null&&!money(inv.subtotal,"Підсумок").eq(total))) fail("Сума позицій не дорівнює сумі накладної.");
  return {lines:prepared,total:total.toFixed(2)};
}
