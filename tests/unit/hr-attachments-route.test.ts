import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import sharp from "sharp";
import { GET, POST } from "@/app/api/documentation/route";

const m = vi.hoisted(() => ({
  session: { id: "delegate", role: "hr_editor", isDemoOrg: false, organizationId: "org", hrOwnerId: "owner" },
  getSession: vi.fn(), from: vi.fn(), eq: vi.fn(), insert: vi.fn(), row: null as unknown,
}));
vi.mock("@/lib/auth", () => ({ getSession: m.getSession }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: m.from }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async () => ({ data: true }) }) }));
const card = "ac0d252d-d1d3-48d5-8759-104c52750bbb";
const attachment = "a880ae65-475b-404a-b78b-f8c0b4acaee2";
const url = "https://example.test/api/documentation";
const ctx = { params: Promise.resolve({}) };

beforeEach(() => {
  vi.clearAllMocks();
  m.getSession.mockResolvedValue(m.session);
  m.row = null;
  m.from.mockImplementation(() => {
    const q = { select: () => q, eq: (k: string, v: string) => { m.eq(k, v); return q; },
      insert: (data: unknown) => { m.insert(data); return q; },
      maybeSingle: async () => ({ data: m.row, error: null }), single: async () => ({ data: m.row, error: null }) };
    return q;
  });
});

it("lets the active documentation account export its saved drafts in Word and Excel only within its owner scope", async () => {
  m.row = { fields: { name: "Synthetic employee" } };
  for (const format of ["docx", "xlsx"]) {
    const res = await GET(new NextRequest(`${url}?download=p2&card=${card}&format=${format}`), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain(`draft.${format}`);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 2).toString()).toBe("PK");
  }
  expect(m.eq).toHaveBeenCalledWith("owner_id", "owner");
  m.row = null;
  expect((await GET(new NextRequest(`${url}?download=p2&card=${card}`), ctx)).status).toBe(404);
  m.getSession.mockResolvedValue({ ...m.session, role: "accountant" });
  expect((await GET(new NextRequest(`${url}?download=p2`), ctx)).status).toBe(403);
  m.getSession.mockResolvedValue(null);
  expect((await GET(new NextRequest(`${url}?download=p2`), ctx)).status).toBe(401);
});

it("uploads a private sanitary booklet image with the server's owner identity and serves it without caching", async () => {
  const jpeg = await sharp({ create: { width: 600, height: 900, channels: 3, background: "white" } }).jpeg().toBuffer();
  const form = new FormData();
  form.set("card", card); form.set("document_key", "sanitary"); form.set("title", "Page 1");
  form.set("photo", new File([new Uint8Array(jpeg)], "sample.jpg", { type: "image/jpeg" }));
  m.row = { id: attachment, document_key: "sanitary", title: "Page 1" };
  const res = await POST(new NextRequest(url, { method: "POST", body: form }), ctx);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ attachment: m.row });
  expect(m.from).toHaveBeenCalledWith("hr_document_attachments");
  expect(m.insert).toHaveBeenCalledWith(expect.objectContaining({
    card_id: card, organization_id: "org", owner_id: "owner", document_key: "sanitary", title: "Page 1",
  }));
  m.row = { jpeg: "\\x" + jpeg.toString("hex") };
  const view = await GET(new NextRequest(`${url}?attachment=${attachment}`), ctx);
  expect(view.headers.get("Cache-Control")).toContain("private, no-store");
  expect(view.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
  expect(view.headers.get("Content-Type")).toBe("image/jpeg");
  expect(Buffer.from(await view.arrayBuffer())).toEqual(jpeg);
  m.row = null;
  expect((await GET(new NextRequest(`${url}?attachment=${attachment}`), ctx)).status).toBe(404);
});

it("allows assigned restaurant admins only, shares new cards with owner, and rejects other workplaces or deletes", async () => {
  const own = "c12cd0cc-b21c-4bcb-9c33-6b7d75d70a99";
  const other = "cc4b166e-6b83-4ace-a596-dfe084531eb1";
  const admin = { ...m.session, role: "restaurant_admin", hrOwnerId: undefined, restaurantIds: [own] };
  m.getSession.mockResolvedValue(admin);
  const row = { id: card, restaurant_id: own };
  m.from.mockImplementation((table: string) => {
    const q = { select: () => q, eq: (k: string, v: string) => { m.eq(k, v); return q; },
      insert: (data: unknown) => { m.insert(data); return q; },
      maybeSingle: async () => ({ data: table === "hr_restaurant_workspaces" ? { owner_id: "owner" } : table === "restaurants" ? { id: own } : row, error: null }) };
    return q;
  });
  const send = (body: unknown) => POST(new NextRequest(url, { method: "POST", body: JSON.stringify(body) }), ctx);
  for (const workplace of [other, "", "accounting", undefined]) {
    expect((await send({ action: "create", name: "Synthetic", position: "", department: "", workplace })).status).toBe(403);
    expect((await send({ action: "edit", card, name: "Synthetic", position: "", department: "", workplace })).status).toBe(403);
  }
  expect(m.insert).not.toHaveBeenCalled();
  expect((await send({ action: "create", name: "Synthetic", position: "", department: "", workplace: own })).status).toBe(200);
  expect(m.insert).toHaveBeenCalledWith(expect.objectContaining({ owner_id: "owner", restaurant_id: own, is_accounting: false }));
  expect((await send({ action: "deleteCard", card, confirmed: true })).status).toBe(403);
  m.getSession.mockResolvedValue({ ...admin, restaurantIds: [] });
  expect((await GET(new NextRequest(url), ctx)).status).toBe(403);
});
