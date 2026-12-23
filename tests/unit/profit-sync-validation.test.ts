import { describe,it,expect } from "vitest";
import { validateNoVat, normalizeNoVat, samePartyName, normalizeNumber, normalizeReceiptNumber, canonicalUnit, splitHouseholdInvoice, isHouseholdLine, type SyncSourceInvoice,type SyncSourceLine,type LocalProduct } from "@/lib/profit-sync-validation";
const invoice:SyncSourceInvoice={invoice_number:"ABC-1",invoice_date:"2026-12-23",supplier_name_raw:"ФОП Тест",supplier_edrpou_raw:null,recipient_name:"ФОП Приймач",recipient_edrpou:null,total_amount:"30.00",subtotal:"30.00",vat_amount:"0",vat_rate:"0",discount_amount:null,discount_percent:null};
const line:SyncSourceLine={line_no:1,name_raw:"Огірок",profit_code:"122066",profit_code_set:true,catalogue_name:"Огірок",quantity:"2",unit:"кг",unit_price:"15",line_total:"30",discount_amount:null,discount_percent:null,vat_rate:"0"};
const local:LocalProduct={code:"122066",name:"Огірок",unit:"кг        ",tax:1};
describe("safe Profit transfer",()=>{
 it("transfers net quantity, not gross weight",()=>{const weighed={...line, quantity:"2",gross_weight:"2.4"};expect(validateNoVat(invoice,[weighed],[local]).lines[0].qty).toBe("2")});
 it("preserves names code quantities and exact amounts",()=>expect(validateNoVat(invoice,[line],[local])).toEqual({total:"30.00",lines:[{line:1,code:"122066",name:"Огірок",qty:"2",unit:"кг",price:"15",total:"30.00",tax:1}]}));
 it("rejects unknown VAT, taxed receipts and mismatched totals",()=>{expect(()=>validateNoVat({...invoice,vat_amount:null},[line],[local])).toThrow();expect(()=>validateNoVat({...invoice,vat_amount:"5"},[line],[local])).toThrow();expect(()=>validateNoVat({...invoice,total_amount:"31"},[line],[local])).toThrow()});
 it("never assumes pieces and kilograms are interchangeable",()=>expect(()=>validateNoVat(invoice,[line],[{...local,unit:"шт."}])).toThrow());
 it("refuses empty codes, blank or different local product names",()=>{expect(()=>validateNoVat(invoice,[{...line,profit_code:null}],[local])).toThrow();expect(()=>validateNoVat(invoice,[line],[{...local,name:""}])).toThrow();expect(()=>validateNoVat(invoice,[line],[{...local,name:"Томат"}])).toThrow()});
 it("catches source arithmetic rather than changing invoice totals",()=>expect(()=>validateNoVat(invoice,[{...line,quantity:"1"}],[local])).toThrow());
 it("normalizes number punctuation and unit abbreviations",()=>{expect(normalizeNumber(" ABC-1 ")).toBe("abc1");expect(normalizeReceiptNumber("АРІ-26/0708")).toBe(normalizeReceiptNumber("API-26/0708"));expect(canonicalUnit("лтр")).toBe("л");expect(canonicalUnit("шт.")).toBe("шт")});
 it("distinguishes F2 legal entities and validates initials",()=>{expect(samePartyName("ФОП Чиженко Сергій Леонідович","ЧИЖЕНКО С.Л. ФОП")).toBe(true);expect(samePartyName("ТОВ ЮРАЙКО","ТОВ ЮРАЙКО Ф2")).toBe(false);expect(samePartyName("ФОП Іваненко","ФОП Петренко")).toBe(false)});
});

describe("household receipts",()=>{
 const cleaning:SyncSourceLine={...line,line_no:2,name_raw:"Мішки для сміття Clean Up 120 л/20 шт",profit_code:null,catalogue_name:undefined,quantity:"1",unit:"шт",unit_price:"20",line_total:"20"};
 it("excludes household and packaging without excluding foods described as packaged",()=>{
   for(const name_raw of ["Пакети папір. 230х70х0мм", "Ємність супна 450мл","Кришка PP","Стакани паперові 270мл","Упаковка SL-35-1","Мішки для сміття Clean Up","Засіб для миття посуду","Рукавички нітрилові","Туалетний папір","Жавілар Плюс"])expect(isHouseholdLine({name_raw})).toBe(true);
   for(const name_raw of ["Курка філе у вакуумній упаковці","Бонаква газ 1.5","Чай пакет","Печиво","Кока-кола","Картопля фрі"])expect(isHouseholdLine({name_raw})).toBe(false);
   expect(isHouseholdLine({name_raw:"Невідоме",category_code:"household"})).toBe(true);
 });
 it("keeps the source total and exports only food subtotal",()=>{const source={...invoice,total_amount:"50",subtotal:"50"};const split=splitHouseholdInvoice(source,[line,cleaning]);expect(source.total_amount).toBe("50");expect(split.invoice.total_amount).toBe("30.00");expect(split.excludedTotal).toBe("20.00");expect(split.items.length).toBe(1);expect(validateNoVat(split.invoice,split.items,[local]).total).toBe("30.00")});
 it("does not export a household-only invoice even when tax is unknown",()=>expect(splitHouseholdInvoice({...invoice,vat_amount:null},[cleaning]).items).toEqual([]));
 it("holds mixed invoices when taxes, discounts or the original total cannot be allocated safely",()=>{expect(()=>splitHouseholdInvoice({...invoice,vat_amount:"8",total_amount:"58"},[line,cleaning])).toThrow();expect(()=>splitHouseholdInvoice({...invoice,total_amount:"50",subtotal:"50",discount_amount:"2"},[line,cleaning])).toThrow();expect(()=>splitHouseholdInvoice({...invoice,total_amount:"99"},[line,cleaning])).toThrow();});
});


describe("approved manual cash receipts without VAT",()=>{
 const source={...invoice,vat_amount:null,vat_rate:null};
 it("allows a manual cash receipt with absent tax fields without modifying its stored invoice",()=>{
   const n=normalizeNoVat(source,[{...line,vat_rate:null}],true);
   expect(source.vat_amount).toBeNull();
   expect(validateNoVat(n,[{...line,vat_rate:null}],[local]).total).toBe("30.00");
 });
 it("allows omitted VAT amount if the invoice explicitly shows a zero rate",()=>{
   expect(normalizeNoVat({...source,vat_rate:"0"},[line],false).vat_amount).toBe("0");
 });
 it("does not assume unknown tax on a photographed receipt",()=>{
   expect(normalizeNoVat(source,[line],false).vat_amount).toBeNull();
 });
 it("never hides positive document or line VAT",()=>{
   expect(normalizeNoVat({...source,vat_rate:"20"},[line],true).vat_amount).toBeNull();
   expect(normalizeNoVat(source,[{...line,vat_rate:"20"}],true).vat_amount).toBeNull();
   expect(normalizeNoVat({...source,vat_amount:"5"},[line],true).vat_amount).toBe("5");
 });
 it("still requires recipient and exact arithmetic",()=>{
   expect(()=>validateNoVat(normalizeNoVat({...source,recipient_name:null},[line],true),[line],[local])).toThrow();
   expect(()=>validateNoVat(normalizeNoVat({...source,total_amount:"31"},[line],true),[line],[local])).toThrow();
 });
});
