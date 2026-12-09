import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { kyivDay, validInvoiceExportDay } from "@/lib/invoice-export-date";
import { GET } from "@/app/api/export/invoice-workbook/route";

const mocks = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), in: vi.fn(), rpc: vi.fn(), role: "accountant",
  restaurant: "2ffd72b8-e27e-4d33-81fc-6a505f180e77", invoice: "3eecccb7-516f-4a26-a692-bf50bc9eef74",
  status: "confirmed", visible: true }));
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
  mocks.role = "accountant"; mocks.status = "confirmed"; mocks.visible = true;
  mocks.from.mockImplementation((table: string) => {
    const invoice = { id: mocks.invoice, invoice_number: "0004", invoice_date: "2026-12-09", status: mocks.status,
      total_amount: 155, prices_include_vat: true, currency: "UAH",
      suppliers: { name: "Supplier" }, restaurants: { name: "Test restaurant" },
      recognition: { extraction: { items: [{ name: { value: "OCR item" }, quantity: { value: "1" }, unit: { value: "кг" } }] } },
    };
    const q = {
      select: vi.fn(() => q), order: vi.fn(() => q),
      eq: (key: string, value: string) => { mocks.eq(table, key, value); return q; },
      in: (key: string, value: string[]) => { mocks.in(table, key, value); return q; },
      limit: vi.fn(async () => ({ data: [invoice] })),
      range: vi.fn(async () => ({ data: [{ invoice_id: mocks.invoice, line_no: 1, name_raw: "Olives",
        profit_code: "000007", profit_code_set: true, products: { profit_code: "000005" },
        unit: "шт", quantity: "2", unit_price: "77.5123", line_total: "155" }] })),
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
  it("labels a downloaded draft and never exports unconfirmed OCR as posted line data", async () => {
    mocks.status = "needs_fix";
    const response = await go("invoice="+mocks.invoice);
    expect(response.status).toBe(200);
    const [invoices, details] = (await file(response)).worksheets;
    expect(invoices.getCell("A4").value).toBe("inv.xlsxDraft");
    expect(invoices.getCell("E7").value).toBe("status.needs_fix");
    expect(details.getCell("G7").value).toBe("OCR item");
    expect(details.getCell("H7").value).toBeNull();
    expect(mocks.from).not.toHaveBeenCalledWith("invoice_items");
  });
  it("returns not found for an invoice outside the authorized organization", async () => {
    mocks.visible = false;
    expect((await go("invoice="+mocks.invoice)).status).toBe(404);
  });
});
