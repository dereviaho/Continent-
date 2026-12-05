import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAIProvider } from "@/lib/ai/providers/openai";

afterEach(() => vi.unstubAllGlobals());

const field = (value: string | null) => ({ value, confidence: value === null ? 0 : 0.99 });
const source = [{ kind: "image" as const, mediaType: "image/jpeg" as const, base64: "Zml4dHVyZQ==", name: "test.jpg" }];
const answer = {
  document_type: "invoice", language: "uk", handwritten: false,
  supplier_legal_type: { value: null, confidence: 0 },
  supplier_iban: field(null),
  recipient_legal_type: { value: null, confidence: 0 },
  recipient_name: field(null),
  recipient_edrpou: field(null),
  supplier_name: field("Тестовий постачальник"), supplier_edrpou: field(null),
  invoice_number: field("TEST-5"), invoice_date: field("2026-12-05"), subtotal: field(null),
  vat_amount: field(null), total_amount: field("200"), vat_rate: field(null),
  prices_include_vat: { value: true, confidence: 0.9 },
  items: [{name: field("Абсент Вінсент"), quantity: field("2"), unit: field("л"),
    unit_price: field("100"), line_total: field("200"), vat_rate: field(null), package_size: field(null), package_unit: field(null)}],
  doubts: [], overall_confidence: 0.99,
};

describe("opt-in Vercel photo gateway transport", () => {
  it("sends an image with structured output to the right endpoint", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () =>
      Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }] }));
    vi.stubGlobal("fetch", fetch);
    const provider = new OpenAIProvider("dummy-oidc", "fixture/vision", "vercel_gateway");
    const result = await provider.extractInvoice(source);
    expect(result.items[0].quantity.value).toBe("2");
    expect(result.invoice_number.value).toBe("TEST-5");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [request, init] = fetch.mock.calls[0];
    expect(String(request)).toBe("https://ai-gateway.vercel.sh/v1/chat/completions");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer dummy-oidc");
    const req = JSON.parse(String(init?.body));
    expect(req.response_format.type).toBe("json_schema");
    expect(req.messages[1].content).toContainEqual({ type:"image_url", image_url:{url:"data:image/jpeg;base64,Zml4dHVyZQ==",detail:"high"} });
  });

  it("does not retry if cost or credits block a request", async () => {
    const fetch = vi.fn(async () => Response.json({ error: { message: "no balance" } }, { status: 402 }));
    vi.stubGlobal("fetch", fetch);
    const provider = new OpenAIProvider("dummy-oidc", "fixture/vision", "vercel_gateway");
    await expect(provider.extractInvoice(source)).rejects.toMatchObject({ code: "ai_quota_exhausted" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
