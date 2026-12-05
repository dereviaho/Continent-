import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  sourceStatus: "uploaded",
  provider: false,
  gateway: false,
  recognitionStarted: vi.fn(),
  after: vi.fn(),
  readInvoice: vi.fn(),
  readFiles: vi.fn(),
  matchDuplicate: vi.fn(),
  markFile: vi.fn(),
  markInvoice: vi.fn(),
  download: vi.fn(),
}));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/env", () => ({ env: { demoMode: false, get aiProvider() { return m.gateway ? "vercel_gateway" : "openai"; } }, getGatewayToken: (headers: Headers) => headers.get("x-vercel-oidc-token"), isAiConfigured: (headers: Headers) => m.provider && (!m.gateway || headers.has("x-vercel-oidc-token")) }));
vi.mock("@/lib/ai/recognize", () => ({ recognizeInvoice: m.recognitionStarted }));
vi.mock("@/lib/notifications", () => ({ notifyInvoiceEvent: vi.fn() }));
vi.mock("@/lib/api", () => ({
  apiRoute: (_opts: unknown, handler: unknown) => handler,
  uuid: { parse: (s: string) => s },
  ApiError: Error,
  dbError: (error: Error) => { throw error; },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: m.readInvoice }) }) }) }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: { from: () => ({ download: m.download }) },
    from: (table: string) => {
      if (table === "invoice_files") return {
        select: (cols: string) => cols === "id"
          ? { eq: () => ({ eq: () => ({ neq: () => ({ limit: m.matchDuplicate }) }) }) }
          : { eq: m.readFiles },
        update: (row: unknown) => ({ eq: () => m.markFile(row) }),
      };
      return { update: (patch: unknown) => ({
        eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: () => m.markInvoice(patch) }) }) }),
      }) };
    },
  }),
}));

import { POST } from "@/app/api/invoices/[id]/finalize/route";

const run = (headers?: HeadersInit) => (POST as unknown as (req: Request, ctx: { params: { id: string } }) => Promise<unknown>)(
  new Request("https://fixture.test", { method: "POST", headers }), { params: { id: "fixture" } });

beforeEach(() => {
  m.provider = false;
  m.gateway = false;
  m.sourceStatus = "uploaded";
  m.readInvoice.mockImplementation(async () => ({ data: { id: "fixture", organization_id: "org", status: m.sourceStatus } }));
  m.readFiles.mockResolvedValue({ data: [{ id: "photo1", storage_path: "private/photo.jpg", mime_type: "image/jpeg" }] });
  m.download.mockResolvedValue({ data: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])]) });
  m.matchDuplicate.mockResolvedValue({ data: [] });
  m.markFile.mockResolvedValue({ error: null });
  m.markInvoice.mockImplementation(async (patch: { status: string }) => ({ data: { status: patch.status }, error: null }));
  m.after.mockImplementation(() => undefined);
});
afterEach(() => vi.resetAllMocks());

describe("finalizing an invoice photo", () => {
  it("retains the verified photo and makes an editable draft without an AI connection", async () => {
    await expect(run()).resolves.toMatchObject({ status: "pending_review" });
    expect(m.markFile).toHaveBeenCalledWith(expect.objectContaining({ is_verified: true }));
    expect(m.markInvoice).toHaveBeenCalledWith(expect.objectContaining({ recognition: { manual: true } }));
    expect(m.after).not.toHaveBeenCalled();
  });

  it("schedules OCR only when configured and does not submit to accounting", async () => {
    m.provider = true;
    await expect(run()).resolves.toMatchObject({ status: "recognizing" });
    expect(m.after).toHaveBeenCalledTimes(1);
    await m.after.mock.calls[0][0]();
    expect(m.recognitionStarted).toHaveBeenCalledWith("fixture", undefined);
  });

  it("carries the request-scoped Vercel token into background OCR", async () => {
    m.provider = true;
    m.gateway = true;
    await expect(run()).resolves.toMatchObject({ status: "pending_review" });
    expect(m.after).not.toHaveBeenCalled();
    await expect(run({ "x-vercel-oidc-token": "fixture-request-token" })).resolves.toMatchObject({ status: "recognizing" });
    await m.after.mock.calls[0][0]();
    expect(m.recognitionStarted).toHaveBeenCalledWith("fixture", "fixture-request-token");
  });
});
