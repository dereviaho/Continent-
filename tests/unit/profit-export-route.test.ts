import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), rpc: vi.fn(), restaurant: "b828c4ea-da5d-46eb-a99b-eb2193ef238f" }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ id: "manager", role: "owner", organizationId: "org", organizationName: "Test org" }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async () => ({ data: true }) }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: m.from, rpc: m.rpc }) }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => ({ t: (key: string) => key }) }));

import { GET } from "@/app/api/export/profit-receipts/route";

const run = (query: string) => GET(new NextRequest("https://example.test/api/export/profit-receipts?" + query), { params: Promise.resolve({}) });
const sample = (code: string | null, id: string, quantity: string) => ({
  invoice_id: id, line_no: 1, product_id: code ?? id, name_raw: "Milk",
  unit: "l", quantity, package_size: null, package_unit: null,
  products: { name: "Milk", profit_code: code },
  invoices: { invoice_number: id, invoice_date: "2026-02-15", suppliers: { name: "Supplier" }, supplier_name_raw: null },
});

beforeEach(() => {
  vi.clearAllMocks();
  m.from.mockImplementation((table: string) => {
    const q = {
      select: vi.fn(() => q),
      eq: (key: string, value: string) => { m.eq(key, value); return q; },
      gte: (key: string, value: string) => { m.eq(key, value); return q; },
      lt: (key: string, value: string) => { m.eq(key, value); return q; },
      order: vi.fn(() => q),
      range: vi.fn(async () => ({ data: [sample("000001", "1", "0.1"), sample("000001", "2", "0.2"), sample(null, "3", "5"),
        { ...sample("000001", "6", "7"), profit_code:"000009", profit_code_set:true },
        { ...sample("000001", "4", "2"), unit: "бут", package_size: "750", package_unit: "мл" },
        { ...sample("000001", "5", "3"), unit: "бут" }] })),
      maybeSingle: vi.fn(async () => ({ data: { id: m.restaurant, name: "Chosen restaurant" } })),
    };
    expect(["restaurants", "invoice_items"]).toContain(table);
    return q;
  });
});

describe("monthly Profit export endpoint", () => {
  it("rejects an omitted or duplicate restaurant before querying invoice data", async () => {
    expect((await run("month=2026-02")).status).toBe(422);
    expect((await run(`month=2026-02&restaurant=${m.restaurant}&restaurant=${m.restaurant}`)).status).toBe(422);
    expect(m.from).not.toHaveBeenCalled();
  });
  it("serves a real four-sheet XLSX scoped to the restaurant, confirmed invoices and inclusive calendar month", async () => {
    const response = await run(`month=2026-02&restaurant=${m.restaurant}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("2026-02");
    expect(m.eq).toHaveBeenCalledWith("organization_id", "org");
    expect(m.eq).toHaveBeenCalledWith("invoices.restaurant_id", m.restaurant);
    expect(m.eq).toHaveBeenCalledWith("invoices.status", "confirmed");
    expect(m.eq).toHaveBeenCalledWith("invoices.invoice_date", "2026-02-01");
    expect(m.eq).toHaveBeenCalledWith("invoices.invoice_date", "2026-03-01");

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await response.arrayBuffer());
    const [totals, details, missing, warnings] = workbook.worksheets;
    expect(workbook.worksheets).toHaveLength(4);
    expect(totals.getCell("A7").value).toBe("000001");
    expect(totals.getCell("C7").value).toBe(1.8);
    const totalsColumns = totals.getColumn(1).values;
    const detailColumns = details.getColumn(4).values;
    expect(totalsColumns).toContain("000009");
    expect(detailColumns).toContain("000009");
    expect(details.getCell("C7").value).toBe("Supplier");
    expect(missing.getCell("B7").value).toBe("3");
    expect(missing.getCell("N7").value).toBe("Milk");
    expect(details.getCell("F10").value).toBe(2);
    expect(details.getCell("G10").value).toBe("бут");
    expect(details.getCell("K10").value).toBe(1.5);
    expect(details.getCell("L10").value).toBe("л");
    expect(warnings.getCell("B7").value).toBe("5");
    expect(warnings.getCell("M7").value).toBe("profit.reportUnknownPackage");
    expect(missing.actualRowCount).toBe(6);
  });
});
