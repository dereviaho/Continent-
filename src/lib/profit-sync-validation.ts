import Decimal from "decimal.js";
import { litresPerPackage,priceForExactLine } from "./invoice-volume";

export type MoneyValue = string | number | null;
export interface SyncSourceLine {
  line_no: number; name_raw: string; profit_code: string | null; profit_code_set: boolean; catalogue_name?: string; category_code?: string | null; product_id?: string | null;
  quantity: MoneyValue; unit: string; unit_price: MoneyValue; line_total: MoneyValue;
  discount_amount: MoneyValue; discount_percent: MoneyValue; vat_rate: MoneyValue; package_size?:MoneyValue; package_unit?:string|null;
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
/** User-approved zero-VAT export projection only after the configured accountant
 * approved this source version. Explicit positive tax or inconsistent totals remain a hold.
 * The stored invoice is never changed. */
export function normalizeNoVat<T extends SyncSourceInvoice>(inv:T, items:SyncSourceLine[], approvedMissingVat:boolean):T {
  if (inv.vat_amount != null) return inv;
  if (!approvedMissingVat && (inv.vat_rate == null || !money(inv.vat_rate,"Ставка ПДВ").isZero())) return inv;
  if ((inv.vat_rate != null && !money(inv.vat_rate,"Ставка ПДВ").isZero()) ||
      items.some(l=>l.vat_rate!=null&&!money(l.vat_rate,"ПДВ рядка").isZero())) return inv;
  if(inv.total_amount==null||!items.length||items.some(l=>l.line_total==null))return inv;
  const total=money(inv.total_amount,"Сума накладної");
  if(inv.subtotal!=null&&!money(inv.subtotal,"Підсумок").eq(total))return inv;
  if(!items.reduce((sum,l)=>sum.plus(money(l.line_total,"Сума")),new Decimal(0)).eq(total))return inv;
  return {...inv,vat_amount:"0"};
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
    // An exact unique Profit code in both catalogues is the identity, not spelling/case.
    if (!item.catalogue_name?.trim()) fail("Рядок "+(idx+1)+": код не знайдено у довіднику Continent.");
    const sourceUnit=canonicalUnit(item.unit),targetUnit=canonicalUnit(p.unit);
    if (!sourceUnit||!targetUnit) fail("Рядок "+(idx+1)+": невідома одиниця товару.");
    if ((item.discount_amount!=null&&!money(item.discount_amount,"Знижка").isZero())||(item.discount_percent!=null&&!money(item.discount_percent,"Знижка").isZero())) fail("Рядок "+(idx+1)+": звірити знижку.");
    if (item.vat_rate!=null&&!money(item.vat_rate,"ПДВ рядка").isZero()) fail("Рядок "+(idx+1)+": ПДВ не відповідає накладній без ПДВ.");
    const q=money(item.quantity,"Кількість"), price=money(item.unit_price,"Ціна"), total=money(item.line_total,"Сума");
    if (q.lte(0)||price.lt(0)||total.lt(0)||!q.times(price).toDecimalPlaces(2).eq(total)) fail("Рядок "+(idx+1)+": кількість × ціна не дорівнює сумі.");
    let exportQty=q,exportPrice=price;
    if(sourceUnit!==targetUnit){
      const count=(u:string|null)=>u==="шт"||u==="пл";
      const pack=litresPerPackage(item.package_size,item.package_unit);
      if(pack&&sourceUnit==="л"&&count(targetUnit)){
        exportQty=q.div(pack);
        if(!exportQty.isInteger())fail("Рядок "+(idx+1)+": літраж не відповідає цілій кількості упаковок.");
      }else if(pack&&count(sourceUnit)&&targetUnit==="л"){
        exportQty=q.times(pack);
        if(exportQty.decimalPlaces()>3)fail("Рядок "+(idx+1)+": перевірте точність літражу.");
      }else if(pack&&count(sourceUnit)&&count(targetUnit)&&q.isInteger()){
        exportQty=q;
      }else fail("Рядок "+(idx+1)+": одиниця "+item.unit+" не відповідає Profit ("+p.unit.trim()+"); вкажіть точний обʼєм упаковки.");
      const converted=priceForExactLine(exportQty.toFixed(),total.toFixed(2));
      if(converted===null)fail("Рядок "+(idx+1)+": неможливо перерахувати ціну без зміни суми.");
      exportPrice=new Decimal(converted!);
    }
    prepared.push({line:idx+1,code:p.code,name:p.name.trim(),qty:exportQty.toString(),unit:p.unit.trim(),price:exportPrice.toString(),total:total.toFixed(2),tax:p.tax});
  }
  const total=money(inv.total_amount,"Сума накладної");
  if (!prepared.reduce((a,l)=>a.plus(l.total),new Decimal(0)).eq(total) || (inv.subtotal!=null&&!money(inv.subtotal,"Підсумок").eq(total))) fail("Сума позицій не дорівнює сумі накладної.");
  return {lines:prepared,total:total.toFixed(2)};
}


// Match explicit categories or unambiguous household item names only; never drop a
// food product just because its description mentions a package or cleaning.
export function isHouseholdLine(line:Pick<SyncSourceLine,"name_raw"|"category_code">) {
  if (["household","packaging"].includes(line.category_code??"")) return true;
  const n=line.name_raw.normalize("NFKC").toLocaleLowerCase("uk").trim();
  const patterns=[
    /^(?:мішки|мешки)\s+для\s+(?:сміття|мусора)/u,
    /^(?:засіб|средство|професійний засіб|helper засіб|clean up засіб|м-р клінер засіб)\s+(?:для|д\/|по)/u,
    /^(?:туалетний|туалетная|туалетный)\s+па[пn][іiи]?[рp]/iu,
    /^(?:серветк|салфетк|рушник|полотенц|рукавичк|рукавиц|перчатк|ганчірк|губк|кухонні ганчірк|мило|мыло|білизна|белизна|жавілар|пральний порошок|стиральный порошок|фольга|папір пергам|пергамент)/u,
    /^(?:пакет(?:и|ів|ы|ов)?\s+(?:вакуум|папір|бумаж|zt-|\d|еко|эко|для столов)|контейнер\s+(?:напівпроз|прозор|пласт|тр\b)|ємність\s+супна|кришка\s+(?:pp|рр|d\d|д\/|для стак|стак)|крышка\s+(?:pp|для стак)|стакан(?:и|чики)?\s+(?:паперов|бумаж|ст|сг|\d+\s*мл)|соусник\s+з\s+криш|упаковка\s+sl[- ]?\d)/u,
  ];
  return patterns.some(p=>p.test(n));
}
/** Never mutate the original Continent receipt. For a mixed, explicit no-VAT,
 * undiscounted invoice, build a separate subtotal for the food receipt only. */
export function splitHouseholdInvoice<T extends SyncSourceInvoice>(inv:T,items:SyncSourceLine[]) {
  if(!items.length)fail("Відсутні товарні рядки.");
  const excluded=items.filter(isHouseholdLine), included=items.filter(l=>!isHouseholdLine(l));
  if(excluded.length===0)return {invoice:inv,items:included,excludedCount:0,excludedTotal:"0.00",originalTotal:inv.total_amount};
  const excludedTotal=excluded.reduce((sum,l)=>sum.plus(money(l.line_total,"Сума госптовару")),new Decimal(0));
  if(included.length===0)return {invoice:inv,items:[],excludedCount:excluded.length,excludedTotal:excludedTotal.toFixed(2),originalTotal:inv.total_amount};
  if(inv.vat_amount==null||!money(inv.vat_amount,"ПДВ").isZero()||(inv.vat_rate!=null&&!money(inv.vat_rate,"Ставка ПДВ").isZero())||items.some(l=>l.vat_rate!=null&&!money(l.vat_rate,"ПДВ рядка").isZero()))
    fail("Змішана накладна з ПДВ або невідомим ПДВ: потрібно звірити податковий розподіл.");
  if((inv.discount_amount!=null&&!money(inv.discount_amount,"Знижка").isZero())||(inv.discount_percent!=null&&!money(inv.discount_percent,"Знижка").isZero()))
    fail("Змішана накладна зі знижкою документа: розподіл потрібно звірити.");
  const full=money(inv.total_amount,"Загальна сума"), food=included.reduce((sum,l)=>sum.plus(money(l.line_total,"Сума товару")),new Decimal(0));
  if(excludedTotal.lt(0)||food.lt(0)||!food.plus(excludedTotal).eq(full)||(inv.subtotal!=null&&!money(inv.subtotal,"Підсумок").eq(full)))
    fail("Сума продуктів та госптоварів не дорівнює вихідній накладній.");
  return {invoice:{...inv,total_amount:food.toFixed(2),subtotal:food.toFixed(2)},items:included.map((l,i)=>({...l,line_no:i+1})),excludedCount:excluded.length,excludedTotal:excludedTotal.toFixed(2),originalTotal:full.toFixed(2)};
}
