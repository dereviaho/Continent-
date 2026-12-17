import { describe, expect, it } from "vitest";
import { confirmSchema, isValidUkrainianIban, recognizedSupplierIban } from "@/lib/validation/invoice";

const validIban = "UA213223130000026007233566001";
const fixture = {
  version: 1, supplier: { name: "Fixture supplier" }, invoice_number: "ABC", invoice_date: "2026-12-05",
  prices_include_vat: true, total_amount: "1",
  items: [{ name_raw: "Fixture item", quantity: "1", unit: "кг", unit_price: "1", line_total: "1" }],
};

describe("invoice legal details", () => {
  it("validates Ukrainian IBAN including the checksum", () => {
    expect(isValidUkrainianIban(validIban)).toBe(true);
    for (const invalid of [validIban.replace(/1$/, "2"), validIban.slice(0, -1), "GB29NWBK60161331926819", "UA000000000000000000000000000"]) {
      expect(isValidUkrainianIban(invalid)).toBe(false);
    }
  });

  it("normalizes entered spaces and case but preserves leading zeroes in IDs", () => {
    const parsed = confirmSchema.parse({ ...fixture, recipient_name: "  ТОВ Тест  ", recipient_edrpou: "01234567", supplier_iban: "ua21 3223\u00a01300\u202f0002 6007\t2335 6600 1" });
    expect(parsed).toMatchObject({ recipient_name: "ТОВ Тест", recipient_edrpou: "01234567", supplier_iban: validIban });
  });

  it("preserves omission and supports explicit clearing", () => {
    const parsed = confirmSchema.parse(fixture);
    for (const key of ["recipient_name", "recipient_edrpou", "supplier_iban", "supplier_legal_type", "recipient_legal_type"]) expect(parsed).not.toHaveProperty(key);
    expect(confirmSchema.parse({ ...fixture, recipient_name: null, recipient_edrpou: "", supplier_iban: "  " }))
      .toMatchObject({ recipient_name: null, recipient_edrpou: null, supplier_iban: null });
    expect(confirmSchema.safeParse({ ...fixture, recipient_edrpou: "123456789", supplier_iban: "UA123" }).success).toBe(false);
  });
  it("lets a cash invoice confirm without IBAN, including after invalid OCR", () => {
    for (const raw of [null, undefined, "", "12345678", validIban.slice(0, -1) + "2"]) {
      expect(recognizedSupplierIban(raw)).toBe("");
      expect(confirmSchema.parse({ ...fixture, cash_purchase: true, supplier: { name: "Fixture supplier", edrpou: null }, supplier_iban: recognizedSupplierIban(raw) || null, recipient_edrpou: null })).toMatchObject({ cash_purchase: true, supplier_iban: null, recipient_edrpou: null });
    }
    expect(recognizedSupplierIban("ua21 3223130000026007233566001")).toBe(validIban);
    expect(confirmSchema.safeParse({ ...fixture, supplier_iban: "UA123" }).success).toBe(false);
  });

  it("observes independent FOP/TOV choices for recipient and supplier", () => {
    expect(confirmSchema.parse({ ...fixture, supplier_legal_type: "fop", recipient_legal_type: "tov" }))
      .toMatchObject({ supplier_legal_type: "fop", recipient_legal_type: "tov" });
    expect(confirmSchema.parse({ ...fixture, supplier_legal_type: null, recipient_legal_type: null }))
      .toMatchObject({ supplier_legal_type: null, recipient_legal_type: null });
    expect(confirmSchema.safeParse({ ...fixture, supplier_legal_type: "other" }).success).toBe(false);
  });

});
