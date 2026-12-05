import { after } from "next/server";
import { apiRoute, ApiError, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { recognizeInvoice } from "@/lib/ai/recognize";
import { env, getGatewayToken, isAiConfigured } from "@/lib/env";

export const maxDuration = 300;

/** Повторне розпізнавання (для непідтверджених накладних). */
export const POST = apiRoute<{ id: string }>({ capability: "uploadInvoices", rateLimit: { limit: 20, windowSec: 600, key: "recognize" } }, async (req, { params }) => {
  const id = uuid.parse(params.id);
  const supabase = await createClient();
  const { data: inv } = await supabase.from("invoices").select("id, status, invoice_files(id)").eq("id", id).maybeSingle();
  if (!inv) throw new ApiError(404, "invoice_not_found");
  if (inv.status === "confirmed" || inv.status === "recognizing") throw new ApiError(409, "invalid_status");
  if (!(inv.invoice_files as unknown[])?.length) throw new ApiError(422, "no_files");
  if (!isAiConfigured(req.headers) && !env.demoMode) throw new ApiError(409, "ai_not_configured");
  const { data: started, error } = await supabase.from("invoices").update({ status: "recognizing" })
    .eq("id", id).eq("status", inv.status).select("id").maybeSingle();
  if (error) throw new ApiError(403, "forbidden");
  if (!started) throw new ApiError(409, "invalid_status");
  const token = env.aiProvider === "vercel_gateway" ? getGatewayToken(req.headers) : undefined;
  after(() => recognizeInvoice(id, token));
  return { status: "recognizing" };
});
