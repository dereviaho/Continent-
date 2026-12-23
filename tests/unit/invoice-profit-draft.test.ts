import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { InvoiceEditor, type EditorInitial, type EditorItem } from "@/components/invoices/invoice-editor";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/i18n/client", () => ({ useT: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/toast", () => ({ useToast: () => vi.fn() }));
vi.mock("@/components/invoices/product-picker", () => ({ ProductPicker: () => null }));

const line = (key: string, name: string, confidence: number): EditorItem => ({
  key, name_raw: name, quantity: "1", unit: "кг", unit_price: "100", line_total: "100",
  package_size: "", package_unit: "", vat_rate: "", newCategoryId: "",
  product: { product_id: null, product_label: null, product_unit: null },
  conf: { name: confidence },
});

it("renders the selected Profit codes in OCR draft rows before photo confirmation", () => {
  const initial: EditorInitial = {
    supplier: { id: null, name: "Test", edrpou: "" }, supplier_legal_type: "", supplier_iban: "",
    recipient_legal_type: "", recipient_name: "", recipient_edrpou: "", invoice_number: "Test",
    invoice_date: "2026-12-07", subtotal: "300", vat_amount: "0", vat_rate: "0", total_amount: "300",
    prices_include_vat: true, due_date: "", review_comment: "", conf: {},
    items: [
      line("r0", "Соус солодкий Чилі Сонячна Долина", 0.72),
      { ...line("r1", "Абсент Вінснт", 0.95), article_number: "00017" },
      { ...line("r2", "Соус солодкий Чилі", 0.96), unit: "шт", quantity: "4" },
    ],
  };
  const markup = renderToStaticMarkup(createElement(InvoiceEditor, {
    invoiceId: "test", version: 1, initial, mode: "confirm", categories: [], suppliers: [],
    canMarkFix: false, tolerance: 0.05, requirePhotoReview: true,
    profitCatalogue: [
      { code: "880072", name: "Соус солодкий Чилі Сонячна Долина" },
      { code: "880058", name: "Соус солодкий Чілі Ранкова Зірка" },
      { code: "142206", name: "Абсент Вінсент" },
    ],
  }));
  const fields = [...markup.matchAll(/<select[^>]*aria-label="prod.profitCode"[^>]*>(.*?)<\/select>/g)].map((m) => m[1]);
  expect(fields).toHaveLength(3);
  expect(fields[0]).toContain('value="880072" selected=""');
  expect(fields[1]).toContain('value="142206" selected=""');
  expect(fields[2]).toContain('value="" selected=""');
  expect(fields[2]).toContain('value="880058"');
  const unitFields = [...markup.matchAll(/<select[^>]*aria-label="inv.unit"[^>]*>(.*?)<\/select>/g)].map((m) => m[1]);
  expect(unitFields).toHaveLength(3);
  for (const options of unitFields) {
    expect([...options.matchAll(/<option value="([^"]+)"/g)].map((match) => match[1])).toEqual(["кг", "л", "шт"]);
  }
  expect(unitFields[0]).toContain('value="кг" selected=""');
  expect(unitFields[2]).toContain('value="шт" selected=""');
  expect(markup.match(/aria-label="inv.qty"/g)).toHaveLength(3);
  expect(markup.match(/aria-label="inv.articleNumber"/g)).toHaveLength(3);
  expect(markup).toMatch(/aria-label="inv.articleNumber"[^>]*value="00017"/);
  expect(markup).toContain("inv.pieceCapacity");
  expect(markup.match(/aria-label="inv.packagingDetails"/g)).toHaveLength(3);
  expect(markup.match(/aria-label="inv.packageMeasurement"/g)).toHaveLength(3);
  expect(markup).toMatch(/aria-label="inv.qty"[^>]*value="4"/);
  expect(markup).toContain("inv.photoReviewChecked");
  expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>.*?inv.confirm<\/button>/);
});

it("prefills a learned code only for the same supplier, item and pack", () => {
  const catalogue = [
    { code: "0100", name: "Оливки чорні" },
    { code: "0200", name: "Оливки зелені" },
  ];
  const render = (supplierId: string, packageSize: string) => {
    const items = [{ ...line("r0", "Оливки", 0.73), unit: "пл", package_unit: "мл", package_size: packageSize }];
    const initial: EditorInitial = {
      supplier: { id: supplierId, name: "Test", edrpou: "" }, supplier_legal_type: "", supplier_iban: "",
      recipient_legal_type: "", recipient_name: "", recipient_edrpou: "", invoice_number: "Test",
      invoice_date: "2026-12-07", subtotal: "100", vat_amount: "0", vat_rate: "0", total_amount: "100",
      prices_include_vat: true, due_date: "", review_comment: "", conf: {}, items,
    };
    return renderToStaticMarkup(createElement(InvoiceEditor, {
      invoiceId:"test", version:1, initial, mode:"confirm", categories:[], suppliers:[],
      canMarkFix:false, tolerance:0.05, requirePhotoReview:true, profitCatalogue:catalogue,
      profitAliasSupplierId:"supplier-1", profitAliases:[
        { normalized_name:"оливки", unit:"пл", pack_key:"0.75:л", profit_code:"0200" },
      ],
    }));
  };
  expect(render("supplier-1","750")).toContain('value="0200" selected=""');
  expect(render("supplier-1","750")).toContain("inv.profitRemembered");
  expect(render("supplier-1","750")).toContain('value="пл" selected=""');
  expect(render("supplier-1","750")).toContain("inv.packagingDetails");
  expect(render("supplier-1","750")).toContain('value="750"');
  expect(render("supplier-2","750")).not.toContain('value="0200" selected=""');
  expect(render("supplier-1","500")).not.toContain('value="0200" selected=""');
});

it("renders editable Profit codes for confirmed lines without auto-changing recorded data", () => {
  const initial: EditorInitial = {
    supplier: { id: null, name: "Test", edrpou: "" }, supplier_legal_type: "", supplier_iban: "",
    recipient_legal_type: "", recipient_name: "", recipient_edrpou: "", invoice_number: "Test",
    invoice_date: "2026-12-10", subtotal: "400", vat_amount: "0", vat_rate: "0", total_amount: "400",
    prices_include_vat: true, due_date: "", review_comment: "", conf: {},
    items: [
      line("r0", "Оливки чорні", 1),
      { ...line("r1", "Оливки чорні", 1), savedLineProfitCode: "00200" },
      { ...line("r2", "Оливки чорні", 1), product: { ...line("r2", "Оливки чорні", 1).product, profit_code: "00300" } },
      { ...line("r3", "Оливки чорні", 1), savedLineProfitCode: null,
        product: { ...line("r3", "Оливки чорні", 1).product, profit_code: "00300" } },
    ],
  };
  const markup = renderToStaticMarkup(createElement(InvoiceEditor, {
    invoiceId: "test", version: 4, initial, mode: "edit", categories: [], suppliers: [],
    canMarkFix: false, tolerance: 0.05,
    profitCatalogue: [{ code: "00100", name: "Оливки чорні" }, { code: "00200", name: "Оливки зелені" }, { code: "00300", name: "Оливки Каламата" }],
  }));
  const fields = [...markup.matchAll(/<select[^>]*aria-label="prod.profitCode"[^>]*>(.*?)<\/select>/g)].map((m) => m[1]);
  expect(fields).toHaveLength(4);
  expect(fields[0]).toContain('value="" selected=""');
  expect(fields[0]).toContain('value="00100"');
  expect(fields[1]).toContain('value="00200" selected=""');
  expect(fields[2]).toContain('value="00300" selected=""');
  expect(fields[3]).toContain('value="" selected=""');
  expect(markup.match(/>prod.profitSearch<\/button>/g)).toHaveLength(4);
  expect(markup).toContain("inv.saveChanges");
  expect(markup.match(/aria-label="inv.packagingDetails"/g)).toHaveLength(4);
});

it("shows optional IBAN for photo drafts with a clear action when populated", () => {
  const render = (supplier_iban: string, rejectedSupplierIban = false, cashPurchase = false, mode: "confirm" | "edit" = "confirm") =>
    renderToStaticMarkup(createElement(InvoiceEditor, {
      invoiceId: "cash-test", version: 1, mode, categories: [], suppliers: [],
      canMarkFix: false, tolerance: 0.05, requirePhotoReview: true,
      initial: {
        supplier: { id: null, name: "Test", edrpou: "" }, supplier_legal_type: "", supplier_iban, rejectedSupplierIban, cashPurchase,
        recipient_legal_type: "", recipient_name: "", recipient_edrpou: "", invoice_number: "Cash",
        invoice_date: "2026-12-17", subtotal: "100", vat_amount: "0", vat_rate: "0", total_amount: "100",
        prices_include_vat: true, due_date: "", review_comment: "", conf: {},
        items: [line("r0", "Оливки чорні", 1)],
      },
    }));
  const empty = render("");
  expect(empty.match(/<input[^>]*aria-label="inv.supplierIbanOptional"[^>]*>/)?.[0]).not.toContain("required");
  expect(empty).toContain("inv.ibanOptionalHint");
  const cash = render("UA123", true, true);
  expect(cash).toMatch(/<button[^>]*aria-pressed="true"[^>]*>inv.cashPurchase<\/button>/);
  expect(cash).not.toContain('aria-label="inv.supplierIbanOptional"');
  expect(cash).not.toContain("inv.recipientTaxCode");
  expect(cash).toContain("inv.cashRecipientHint");
  expect(cash).toMatch(/<button[^>]*aria-pressed="false"[^>]*>inv.nonCashPurchase<\/button>/);
  const editCash = render("", false, true, "edit");
  expect(editCash).toContain("inv.recipientTaxCode");
  expect(editCash).toContain("inv.saveChanges");
  expect(render("", false, false, "edit")).toMatch(/<button[^>]*aria-pressed="true"[^>]*>inv.nonCashPurchase<\/button>/);
  expect(cash).toContain("inv.photoReviewChecked");
  expect(empty).toContain("inv.photoReviewChecked");
  expect(render("", true)).toContain("inv.ibanNotRecognized");
  expect(render("UA213223130000026007233566001")).toMatch(/<button type="button"[^>]*>inv.withoutIban<\/button>/);
});
