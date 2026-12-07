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
      line("r1", "Абсент Вінснт", 0.95),
      line("r2", "Соус солодкий Чилі", 0.96),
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
  expect(markup).toContain("inv.photoReviewChecked");
  expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>.*?inv.confirm<\/button>/);
});
