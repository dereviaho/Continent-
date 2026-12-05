import "server-only";
import OpenAI from "openai";
import { ExtractionSchema, MatchSchema, toStrictJsonSchema, type Extraction, type MatchResult } from "@/lib/ai/schema";
import { EXTRACTION_INSTRUCTION, EXTRACTION_SYSTEM, MATCH_SYSTEM } from "@/lib/ai/prompt";
import type { PreparedInput } from "@/lib/ai/prepare";
import { AiError, type AiProvider, type MatchCandidateLine } from "./types";
import type { z } from "zod";

/** Альтернативний провайдер (AI_PROVIDER=openai). */
export class OpenAIProvider implements AiProvider {
  private client: OpenAI;
  constructor(apiKey: string, readonly model: string, readonly name = "openai") {
    const gateway = this.name === "vercel_gateway";
    this.client = new OpenAI({
      apiKey, maxRetries: gateway ? 0 : 2, timeout: 240_000,
      ...(gateway ? { baseURL: "https://ai-gateway.vercel.sh/v1" } : {}),
    });
  }

  private async run<T>(system: string, content: OpenAI.Chat.ChatCompletionContentPart[], schema: z.ZodType, name: string): Promise<T> {
    try {
      const res = await this.client.chat.completions.create({
        model: this.model,
        ...(this.name === "vercel_gateway" ? { max_completion_tokens: 8000 } : {}),
        messages: [
          { role: "system", content: system },
          { role: "user", content },
        ],
        response_format: { type: "json_schema", json_schema: { name, strict: true, schema: toStrictJsonSchema(schema) } },
      });
      const choice = res.choices[0];
      if (choice?.message?.refusal) throw new AiError("ai_refused");
      if (choice?.finish_reason === "length") throw new AiError("ai_output_truncated");
      const parsed = schema.safeParse(JSON.parse(choice?.message?.content ?? "null"));
      if (!parsed.success) throw new AiError("ai_invalid_output");
      return parsed.data as T;
    } catch (e) {
      if (e instanceof AiError) throw e;
      if (e instanceof OpenAI.AuthenticationError) throw new AiError("ai_auth_failed");
      if (e instanceof OpenAI.RateLimitError) throw new AiError("ai_rate_limited");
      if (e instanceof OpenAI.APIError && e.status === 402) throw new AiError("ai_quota_exhausted");
      if (e instanceof OpenAI.APIError) throw new AiError("ai_unavailable");
      if (e instanceof SyntaxError) throw new AiError("ai_invalid_output");
      throw e;
    }
  }

  extractInvoice(inputs: PreparedInput[]) {
    const content: OpenAI.Chat.ChatCompletionContentPart[] = [];
    inputs.forEach((inp, i) => {
      content.push({ type: "text", text: `File ${i + 1}: ${inp.name}` });
      if (inp.kind === "image") {
        content.push({ type: "image_url", image_url: { url: `data:${inp.mediaType};base64,${inp.base64}`, detail: "high" } });
      } else if (inp.kind === "pdf") {
        content.push({ type: "file", file: { filename: inp.name, file_data: `data:application/pdf;base64,${inp.base64}` } });
      } else {
        content.push({ type: "text", text: inp.text });
      }
    });
    content.push({ type: "text", text: EXTRACTION_INSTRUCTION });
    return this.run<Extraction>(EXTRACTION_SYSTEM, content, ExtractionSchema, "invoice_extraction");
  }

  matchProducts(lines: MatchCandidateLine[]) {
    return this.run<MatchResult>(MATCH_SYSTEM, [{ type: "text", text: JSON.stringify({ lines }) }], MatchSchema, "product_match");
  }
}
