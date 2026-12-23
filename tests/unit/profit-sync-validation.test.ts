import { describe,it,expect } from "vitest";
import { validateNoVat, samePartyName, normalizeNumber, normalizeReceiptNumber, canonicalUnit, type SyncSourceInvoice,type SyncSourceLine,type LocalProduct } from "@/lib/profit-sync-validation";
const invoice:SyncSourceInvoice={invoice_number:"ABC-1",invoice_date:"2026-12-23",supplier_name_raw:"ФОП Тест",supplier_edrpou_raw:null,recipient_name:"ФОП Приймач",recipient_edrpou:null,total_amount:"30.00",subtotal:"30.00",vat_amount:"0",vat_rate:"0",discount_amount:null,discount_percent:null};
const line:SyncSourceLine={line_no:1,name_raw:"Огірок",profit_code:"122066",profit_code_set:true,catalogue_name:"Огірок",quantity:"2",unit:"кг",unit_price:"15",line_total:"30",discount_amount:null,discount_percent:null,vat_rate:"0"};
const local:LocalProduct={code:"122066",name:"Огірок",unit:"кг        ",tax:1};
describe("safe Profit transfer",()=>{
 it("preserves names code quantities and exact amounts",()=>expect(validateNoVat(invoice,[line],[local])).toEqual({total:"30.00",lines:[{line:1,code:"122066",name:"Огірок",qty:"2",unit:"кг",price:"15",total:"30.00",tax:1}]}));
 it("rejects unknown VAT, taxed receipts and mismatched totals",()=>{expect(()=>validateNoVat({...invoice,vat_amount:null},[line],[local])).toThrow();expect(()=>validateNoVat({...invoice,vat_amount:"5"},[line],[local])).toThrow();expect(()=>validateNoVat({...invoice,total_amount:"31"},[line],[local])).toThrow()});
 it("never assumes pieces and kilograms are interchangeable",()=>expect(()=>validateNoVat(invoice,[line],[{...local,unit:"шт."}])).toThrow());
 it("refuses empty codes, blank or different local product names",()=>{expect(()=>validateNoVat(invoice,[{...line,profit_code:null}],[local])).toThrow();expect(()=>validateNoVat(invoice,[line],[{...local,name:""}])).toThrow();expect(()=>validateNoVat(invoice,[line],[{...local,name:"Томат"}])).toThrow()});
 it("catches source arithmetic rather than changing invoice totals",()=>expect(()=>validateNoVat(invoice,[{...line,quantity:"1"}],[local])).toThrow());
 it("normalizes number punctuation and unit abbreviations",()=>{expect(normalizeNumber(" ABC-1 ")).toBe("abc1");expect(normalizeReceiptNumber("АРІ-26/0708")).toBe(normalizeReceiptNumber("API-26/0708"));expect(canonicalUnit("лтр")).toBe("л");expect(canonicalUnit("шт.")).toBe("шт")});
 it("distinguishes F2 legal entities and validates initials",()=>{expect(samePartyName("ФОП Чиженко Сергій Леонідович","ЧИЖЕНКО С.Л. ФОП")).toBe(true);expect(samePartyName("ТОВ ЮРАЙКО","ТОВ ЮРАЙКО Ф2")).toBe(false);expect(samePartyName("ФОП Іваненко","ФОП Петренко")).toBe(false)});
});
