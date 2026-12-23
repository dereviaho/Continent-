import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { kyivDay, validInvoiceExportDay } from "@/lib/invoice-export-date";
import { GET } from "@/app/api/export/invoice-workbook/route";

const mocks = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), in: vi.fn(), rpc: vi.fn(), role: "accountant",
  restaurant: "2ffd72b8-e27e-4d33-81fc-6a505f180e77", invoice: "3eecccb7-516f-4a26-a692-bf50bc9eef74",
  status: "confirmed", visible: true, discounts: false, article: null as string | null }));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ id: "user", role: mocks.role, organizationId: "org", organizationName: "Test" }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async () => ({ data: true }) }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => ({ t: (key: string) => key }) }));

const go = (params: string) => GET(new NextRequest("https://example.test/api/export/invoice-workbook?" + params), { params: Promise.resolve({}) });
const file = async (response: Response) => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await response.arrayBuffer());
  return book;
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "accountant"; mocks.status = "confirmed"; mocks.visible = true; mocks.discounts = false; mocks.article = null;
  mocks.from.mockImplementation((table: string) => {
    const invoice = { id: mocks.invoice, invoice_number: "0004", invoice_date: "2026-12-09", status: mocks.status,
      subtotal: 129.17, vat_amount: 25.83, total_amount: 155, prices_include_vat: true, currency: "UAH",
      ...(mocks.discounts ? { discount_amount: 5, discount_percent: 3.125 } : {}),
      supplier_legal_type: "tov", supplier_iban: "UA123456789012345678901234567", recipient_name: "Test recipient",
      suppliers: { name: "Supplier" }, restaurants: { name: "Test restaurant" },
      recognition: { extraction: { items: [{ name: { value: "OCR item" }, quantity: { value: "1" }, unit: { value: "кг" } }] } },
    };
    const q = {
      select: vi.fn(() => q), order: vi.fn(() => q),
      eq: (key: string, value: string) => { mocks.eq(table, key, value); return q; },
      in: (key: string, value: string[]) => { mocks.in(table, key, value); return q; },
      limit: vi.fn(async () => ({ data: [invoice] })),
      range: vi.fn(async () => ({ data: [{ invoice_id: mocks.invoice, line_no: 1, name_raw: "Olives",
        article_number: mocks.article, profit_code: "000007", profit_code_set: true, products: { profit_code: "000005" },
        unit: "шт", quantity: "2", unit_price: "77.5123", line_total: mocks.discounts ? "160" : "155",
        ...(mocks.discounts ? { discount_amount: 2, discount_percent: 1.23 } : {}) }] })),
      maybeSingle: vi.fn(async () => ({ data: !mocks.visible ? null : table === "restaurants" ? { id: mocks.restaurant, name:"Test restaurant" } : invoice })),
    };
    expect(["invoices","restaurants","invoice_items"]).toContain(table);
    return q;
  });
});

describe("invoice workbooks", () => {
  it("validates strict dates and uses Kyiv dates near midnight", () => {
    expect(kyivDay(new Date("2026-12-09T22:15:00Z"))).toBe("2026-12-10");
    expect(validInvoiceExportDay("2026-02-29")).toBe(false);
    expect(validInvoiceExportDay("2028-02-29")).toBe(true);
  });
  it("rejects mixed filters and blocks staff before database access", async () => {
    expect((await go("day=2026-02-30&restaurant="+mocks.restaurant)).status).toBe(422);
    expect((await go("invoice="+mocks.invoice+"&day=2026-12-09")).status).toBe(422);
    mocks.role = "restaurant_admin";
    expect((await go("invoice="+mocks.invoice)).status).toBe(403);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("downloads only the selected day and restaurant, retaining the corrected code and decimal price", async () => {
    const response = await go(`day=2026-12-09&restaurant=${mocks.restaurant}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("invoices-2026-12-09");
    expect(mocks.eq).toHaveBeenCalledWith("invoices","restaurant_id",mocks.restaurant);
    expect(mocks.eq).toHaveBeenCalledWith("invoices","invoice_date","2026-12-09");
    expect(mocks.eq).toHaveBeenCalledWith("invoices","status","confirmed");
    const [invoices, details] = (await file(response)).worksheets;
    expect(invoices.getCell("A7").value).toBe("0004");
    expect(details.getCell("H7").value).toBe("000007");
    expect(details.getCell("M7").value).toBe(77.5123);
    expect(mocks.in).toHaveBeenCalledWith("invoice_items","invoice_id",[mocks.invoice]);
  });
  it("puts a complete single invoice on the first sheet, preserving code, quantities, prices and recorded totals", async () => {
    const response = await go("invoice="+mocks.invoice);
    expect(response.status).toBe(200);
    const workbook = await file(response);
    expect(workbook.worksheets).toHaveLength(1);
    const [sheet] = workbook.worksheets;
    const findRow = (column: number, value: string) => {
      let match = -1;
      sheet.eachRow((row) => { if (row.getCell(column).value === value) match = row.number; });
      expect(match).toBeGreaterThan(0);
      return match;
    };
    expect(sheet.getCell(findRow(1, "inv.number"), 3).value).toBe("0004");
    expect(sheet.getCell(findRow(1, "inv.supplier"), 3).value).toBe("Supplier");
    expect(sheet.getCell(findRow(1, "inv.recipientName"), 3).value).toBe("Test recipient");
    expect(sheet.getCell(findRow(1, "inv.supplierIban"), 3).value).toBe("UA123456789012345678901234567");
    const line = findRow(2, "Olives");
    expect(sheet.getCell(line, 3).value).toBe("000007");
    expect(sheet.getCell(line, 4).value).toBe(2);
    expect(sheet.getCell(line, 5).value).toBe("шт");
    expect(sheet.getCell(line, 8).value).toBe(77.5123);
    expect(sheet.getCell(line, 9).value).toBe(155);
    expect(sheet.getCell(findRow(7, "inv.vat"), 10).value).toBe(25.83);
    const total = sheet.getCell(findRow(7, "inv.grandTotal"), 10);
    expect(total.value).toBe(155);
    expect(total.numFmt).toBe("#,##0.00");
    expect(sheet.pageSetup.fitToWidth).toBe(1);
  });
  it("exports article number as text in both individual and daily workbooks without changing Profit code", async () => {
    mocks.article = "00012345";
    for (const params of ["invoice="+mocks.invoice, `day=2026-12-09&restaurant=${mocks.restaurant}`]) {
      const wb = await file(await go(params));
      const sheet = wb.worksheets.at(-1)!;
      let header = 0, column = 0;
      sheet.eachRow(row => row.eachCell(cell => {
        if (cell.value === "inv.articleNumber") { header = row.number; column = Number(cell.col); }
      }));
      expect(column).toBeGreaterThan(0);
      expect(sheet.getCell(header + 1, column).value).toBe("00012345");
      expect(sheet.getCell(header + 1, column - 1).value).toBe("000007");
      expect(sheet.getCell(header + 1, column + 1).value).toBe(2);
    }
  });
  it("exports separate numeric line and document discounts alongside the actual payable total", async () => {
    mocks.discounts = true;
    const [sheet] = (await file(await go("invoice="+mocks.invoice))).worksheets;
    let line = 0;
    const values: Record<string, unknown> = {};
    sheet.eachRow((row) => {
      if (row.getCell(2).value === "Olives") line = row.number;
      const label = row.getCell(9).value;
      if (typeof label === "string") values[label] = row.getCell(12).value;
    });
    expect(line).toBeGreaterThan(0);
    expect(sheet.getCell(line, 9).value).toBe(2);
    expect(sheet.getCell(line, 10).value).toBeCloseTo(1.23);
    expect(sheet.getCell(line, 11).value).toBe(160);
    expect(values["inv.documentDiscount · inv.discountAmount"]).toBe(5);
    expect(values["inv.documentDiscount · %"]).toBeCloseTo(3.125);
    expect(values["inv.grandTotal"]).toBe(155);
  });
  it("labels a downloaded draft and does not invent unconfirmed Profit codes", async () => {
    mocks.status = "needs_fix";
    const response = await go("invoice="+mocks.invoice);
    expect(response.status).toBe(200);
    const [sheet] = (await file(response)).worksheets;
    expect(sheet.getCell("A3").value).toBe("inv.xlsxDraft");
    let itemRow = 0;
    let hasStatus = false;
    sheet.eachRow((row) => {
      if (row.getCell(2).value === "OCR item") itemRow = row.number;
      if (row.getCell(3).value === "status.needs_fix") hasStatus = true;
    });
    expect(hasStatus).toBe(true);
    expect(itemRow).toBeGreaterThan(0);
    expect(sheet.getCell(itemRow, 3).value).toBeNull();
    expect(mocks.from).not.toHaveBeenCalledWith("invoice_items");
  });
  it("returns not found for an invoice outside the authorized organization", async () => {
    mocks.visible = false;
    expect((await go("invoice="+mocks.invoice)).status).toBe(404);
  });
});
