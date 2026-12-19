import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TransferHistoryPage from "@/app/(app)/transfers/page";
import { ManagerDashboard } from "@/components/dashboard/manager";
import type { SessionUser } from "@/lib/auth";

const { from, requireCapability, getT } = vi.hoisted(() => ({
  from: vi.fn(),
  requireCapability: vi.fn(),
  getT: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requireCapability }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from }) }));
vi.mock("@/lib/i18n/server", () => ({ getT }));
vi.mock("@/lib/analytics", () => ({ fetchInvoiceRows: async () => [], fetchAlerts: async () => [] }));
vi.mock("@/components/charts/charts", () => ({ AreaSeries: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string | { pathname: string; query: Record<string, string> }; children: React.ReactNode }) =>
    createElement("a", { href: typeof href === "string" ? href : href.pathname + "?" + new URLSearchParams(href.query) }, children),
}));

const session = { organizationId: "network", organizationName: "Continent" } as SessionUser;
const row = (i: number) => ({
  id: `transfer-${i}`, source_restaurant_id: "rancho", destination_restaurant_id: "kin",
  transfer_date: i === 0 ? "2026-11-24" : "2026-12-19", transfer_number: `transfer-number-${i}`,
  received_at: i === 0 ? null : "2026-12-19T12:30:00Z",
});

function query(result: unknown) {
  const chain = { select: vi.fn(), eq: vi.fn(), neq: vi.fn(), order: vi.fn(), range: vi.fn(), then: Promise.resolve(result).then.bind(Promise.resolve(result)) };
  for (const fn of [chain.select, chain.eq, chain.neq, chain.order, chain.range]) fn.mockReturnValue(chain);
  return chain;
}

describe("network transfer history", () => {
  const renderHistory = async (page?: string) => renderToStaticMarkup(await TransferHistoryPage({ searchParams: Promise.resolve({ page }) }));

  beforeEach(() => {
    vi.resetAllMocks();
    requireCapability.mockResolvedValue(session);
    getT.mockResolvedValue({ t: (key: string) => key, locale: "uk" });
  });

  it("links the dashboard transfer tile to the all-time history", async () => {
    const transfers = query({ count: 17 });
    from.mockImplementation((table: string) => table === "stock_transfers" ? transfers : query({ data: [], count: 0 }));
    const html = renderToStaticMarkup(await ManagerDashboard({ session, denied: false }));
    expect(html).toMatch(/href="\/transfers"[^>]*>.*?transfer.title.*?>17<.*?dash.allTime/);
    expect(transfers.eq).toHaveBeenCalledWith("organization_id", session.organizationId);
  });

  it("lists both receipt statuses, links the older document, and offers pagination", async () => {
    const transfers = query({ data: Array.from({ length: 41 }, (_, i) => row(i)) });
    const restaurants = query({ data: [{ id: "rancho", name: "Rancho El Gaucho" }, { id: "kin", name: "Kin Kao" }] });
    from.mockImplementation((table: string) => table === "stock_transfers" ? transfers : restaurants);
    const html = await renderHistory();
    expect(requireCapability).toHaveBeenCalledWith("viewAllRestaurants");
    expect(transfers.eq).toHaveBeenCalledWith("organization_id", session.organizationId);
    expect(transfers.range).toHaveBeenCalledWith(0, 40);
    expect(html).toContain("Rancho El Gaucho");
    expect(html).toContain("Kin Kao");
    expect(html).toContain("transfer.received");
    expect(html).toContain("transfer.unacknowledged");
    expect(html).toContain("/invoices/upload?transfer=transfer-0&amp;month=2026-11");
    expect(html).toContain("/transfers?page=2");
    expect(html).not.toContain("transfer-number-40");
    await renderHistory("2");
    expect(transfers.range).toHaveBeenLastCalledWith(40, 80);
  });

  it("distinguishes a failed query from an empty history", async () => {
    from.mockReturnValue(query({ data: [] }));
    expect(await renderHistory()).toContain("transfer.historyEmpty");
    from.mockReturnValue(query({ error: { message: "db unavailable" } }));
    expect(await renderHistory()).toContain("transfer.historyError");
  });

  it("checks access before querying any data", async () => {
    requireCapability.mockRejectedValue(new Error("denied"));
    await expect(renderHistory()).rejects.toThrow("denied");
    expect(from).not.toHaveBeenCalled();
  });
});
