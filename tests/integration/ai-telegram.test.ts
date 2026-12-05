/**
 * Робочий (не демо) шлях розпізнавання та Telegram — на локальних імітаторах API Anthropic і Telegram.
 * Перевіряється справжній код: підготовка файлів (JPEG/PDF/XLSX), запит до провайдера, розбір структурованої
 * відповіді, співставлення товарів, статуси, помилки, сповіщення без повторів.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import sharp from "sharp";
import ExcelJS from "exceljs";

config({ path: ".env.local" });
const enabled = process.env.RUN_INTEGRATION === "1" && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

type Captured = { path: string; body: Record<string, unknown> };

describe.skipIf(!enabled)("розпізнавання ІІ та Telegram (імітатори API)", () => {
  const requests: Captured[] = [];
  const tgMessages: { chat_id: string; text: string }[] = [];
  let mode: "ok" | "auth_error" | "not_invoice" = "ok";
  let server: http.Server;
  let admin: SupabaseClient;
  let orgId: string, restId: string, ownerId: string, supplierName: string, supplierEdrpou: string, productName: string;
  let recognizeInvoice: (id: string) => Promise<void>;
  let notifyInvoiceEvent: (type: "amount_mismatch", id: string) => Promise<void>;

  const f = (value: string | null, confidence = 0.95) => ({ value, confidence });

  function extraction() {
    return {
      document_type: mode === "not_invoice" ? "not_invoice" : "invoice", language: "uk", handwritten: false,
      supplier_legal_type: { value: null, confidence: 0 },
      supplier_iban: f(null, 0),
      recipient_legal_type: { value: null, confidence: 0 },
      recipient_name: f(null, 0),
      recipient_edrpou: f(null, 0),
      supplier_name: f(supplierName), supplier_edrpou: f(supplierEdrpou), invoice_number: f(`AI-${Date.now()}`), invoice_date: f("2026-11-28"),
      subtotal: f("1566.67"), vat_amount: f("313.33"), total_amount: f("1880.00"), vat_rate: f("20"),
      prices_include_vat: { value: true, confidence: 0.9 },
      items: [
        { name: f("Картофель", 0.97), quantity: f("40"), unit: f("кг."), unit_price: f("23,00"), line_total: f("920.00"), vat_rate: f("20"), package_size: f(null, 0), package_unit: f(null, 0) },
        { name: f(productName, 0.6), quantity: f("12"), unit: f("кг"), unit_price: f("80.00", 0.55), line_total: f("960.00"), vat_rate: f("20"), package_size: f(null, 0), package_unit: f(null, 0) },
      ],
      doubts: ["Рядок 2: ціна читається нечітко"], overall_confidence: 0.86,
    };
  }

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = raw ? JSON.parse(raw) : {};
        requests.push({ path: req.url ?? "", body });
        res.setHeader("Content-Type", "application/json");
        if (req.url?.startsWith("/bot")) {
          if (req.url.endsWith("/sendMessage")) tgMessages.push({ chat_id: String(body.chat_id), text: body.text });
          return res.end(JSON.stringify({ ok: true, result: { message_id: 1, username: "test_bot" } }));
        }
        if (mode === "auth_error") {
          res.statusCode = 401;
          return res.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }));
        }
        const system = JSON.stringify(body.system ?? "");
        const payload = system.includes("match supplier invoice line names")
          ? { matches: [{ line: 2, product_id: JSON.parse(body.messages[0].content[0].text).lines.find((l: { line: number }) => l.line === 2)?.candidates[0]?.id ?? null, confidence: 0.93, reason: "та сама назва" }] }
          : extraction();
        res.end(JSON.stringify({
          id: "msg_test", type: "message", role: "assistant", model: body.model,
          content: [{ type: "text", text: JSON.stringify(payload) }],
          stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 },
        }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    Object.assign(process.env, {
      ANTHROPIC_API_KEY: "test-key", ANTHROPIC_BASE_URL: base, AI_PROVIDER: "anthropic",
      NEXT_PUBLIC_DEMO_MODE: "false", TELEGRAM_BOT_TOKEN: "123:test", TELEGRAM_API_URL: base,
    });
    ({ recognizeInvoice } = await import("@/lib/ai/recognize"));
    ({ notifyInvoiceEvent } = await import("@/lib/notifications"));

    admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    orgId = (await admin.from("organizations").select("id").eq("is_demo", true).single()).data!.id;
    restId = (await admin.from("restaurants").select("id").eq("organization_id", orgId).eq("name", "Happy Grill Bar").single()).data!.id;
    ownerId = (await admin.from("users").select("id").eq("email", "owner@demo.continent.test").single()).data!.id;
    const sup = (await admin.from("suppliers").select("name, edrpou").eq("organization_id", orgId).eq("edrpou", "99990004").single()).data!;
    supplierName = sup.name;
    supplierEdrpou = sup.edrpou!;
    productName = "Помідори свіжі червоні"; // немає точного збігу — потрібне співставлення ІІ
    await admin.from("users").update({ telegram_chat_id: "424242", notify_prefs: { price_increase: true, duplicate_invoice: true, recognition_error: true, amount_mismatch: true, telegram: true } }).eq("id", ownerId);
  });

  afterAll(async () => {
    server?.close();
    if (admin) await admin.from("users").update({ telegram_chat_id: null }).eq("id", ownerId);
  });

  async function invoiceWithFiles(files: { name: string; mime: string; data: Buffer }[]) {
    const { data: inv } = await admin.from("invoices").insert({ organization_id: orgId, restaurant_id: restId, uploaded_by: ownerId, status: "uploaded" }).select("id").single();
    for (const [i, file] of files.entries()) {
      const path = `${orgId}/${restId}/${inv!.id}/${i + 1}-${file.name}`;
      const up = await admin.storage.from("invoices").upload(path, file.data, { contentType: file.mime });
      expect(up.error).toBeNull();
      await admin.from("invoice_files").insert({ organization_id: orgId, invoice_id: inv!.id, storage_path: path, original_name: file.name, mime_type: file.mime, size_bytes: file.data.length, page_no: i + 1, is_verified: true });
    }
    return inv!.id as string;
  }

  it("фото + PDF + Excel → один запит до ІІ, структурований результат, пропозиції товарів", async () => {
    mode = "ok";
    const jpeg = await sharp({ create: { width: 3000, height: 4000, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Накладна");
    ws.addRow(["Товар", "К-сть", "Ціна"]);
    ws.addRow(["Картопля", 40, 23]);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
    const id = await invoiceWithFiles([
      { name: "photo.jpg", mime: "image/jpeg", data: jpeg },
      { name: "doc.pdf", mime: "application/pdf", data: pdf },
      { name: "table.xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: xlsx },
    ]);
    const before = requests.length;
    await recognizeInvoice(id);

    const aiCalls = requests.slice(before).filter((r) => r.path.startsWith("/v1/messages"));
    expect(aiCalls).toHaveLength(2); // розпізнавання + співставлення товарів
    const content = (aiCalls[0].body.messages as { content: { type: string; source?: { media_type: string; data: string }; text?: string }[] }[])[0].content;
    const img = content.find((c) => c.type === "image")!;
    expect(img.source!.media_type).toBe("image/jpeg");
    const meta = await sharp(Buffer.from(img.source!.data, "base64")).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(2400); // зменшення великих фото
    expect(content.some((c) => c.type === "document" && c.source?.media_type === "application/pdf")).toBe(true);
    expect(content.some((c) => c.type === "text" && c.text?.includes("Картопля\t40\t23"))).toBe(true);
    expect(aiCalls[0].body.model).toBe("claude-opus-5-5");

    const { data: inv } = await admin.from("invoices").select("*").eq("id", id).single();
    expect(inv!.status).toBe("pending_review");
    expect(inv!.is_demo_recognition).toBe(false);
    expect(inv!.ai_provider).toBe("anthropic");
    expect(String(inv!.total_amount)).toBe("1880"); // PostgREST віддає NUMERIC як число; у коді — лише через Decimal
    expect(inv!.supplier_edrpou_raw).toBe(supplierEdrpou);
    expect(inv!.supplier_id).not.toBeNull(); // знайдено за ЄДРПОУ
    const rec = inv!.recognition as { extraction: { items: { unit: { value: string }; unit_price: { value: string } }[] }; matches: { source: string | null; product_id: string | null }[] };
    expect(rec.extraction.items[0].unit.value).toBe("кг");
    expect(rec.extraction.items[0].unit_price.value).toBe("23");
    expect(rec.matches[0].source).toBe("alias"); // «Картофель» — раніше підтверджений аліас цього постачальника
    expect(rec.matches[1].product_id).not.toBeNull();
    expect(rec.matches[1].source).toBe("ai"); // лише пропозиція, підтверджує співробітник
  });

  it("ІІ каже «не накладна» → помилка розпізнавання + сповіщення в Telegram", async () => {
    mode = "not_invoice";
    const id = await invoiceWithFiles([{ name: "cat.jpg", mime: "image/jpeg", data: await sharp({ create: { width: 50, height: 50, channels: 3, background: "#000" } }).jpeg().toBuffer() }]);
    const tgBefore = tgMessages.length;
    await recognizeInvoice(id);
    const { data: inv } = await admin.from("invoices").select("status, recognition_error").eq("id", id).single();
    expect(inv).toEqual({ status: "recognition_error", recognition_error: "not_invoice" });
    const sent = tgMessages.slice(tgBefore);
    expect(sent.some((m) => m.chat_id === "424242" && m.text.includes("CONTINENT CONTROL"))).toBe(true);
  });

  it("невірний API-ключ → зрозуміла помилка, без падіння", async () => {
    mode = "auth_error";
    const id = await invoiceWithFiles([{ name: "x.jpg", mime: "image/jpeg", data: await sharp({ create: { width: 50, height: 50, channels: 3, background: "#fff" } }).jpeg().toBuffer() }]);
    await recognizeInvoice(id);
    const { data: inv } = await admin.from("invoices").select("status, recognition_error").eq("id", id).single();
    expect(inv).toEqual({ status: "recognition_error", recognition_error: "ai_auth_failed" });
  });

  it("Telegram: повідомлення у форматі CONTINENT CONTROL і без повторів однієї події", async () => {
    mode = "ok";
    const id = await invoiceWithFiles([]);
    const before = tgMessages.length;
    await notifyInvoiceEvent("amount_mismatch", id);
    await notifyInvoiceEvent("amount_mismatch", id);
    const sent = tgMessages.slice(before).filter((m) => m.chat_id === "424242");
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toMatch(/^<b>CONTINENT CONTROL<\/b>/);
    expect(sent[0].text).toContain("Ресторан: Happy Grill Bar");
    const { data: n } = await admin.from("notifications").select("telegram_status").eq("event_key", `amount_mismatch:${id}`).eq("user_id", ownerId).single();
    expect(n!.telegram_status).toBe("sent");
  });
});
