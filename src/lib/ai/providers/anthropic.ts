import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { ExtractionSchema, MatchSchema } from "@/lib/ai/schema";
import { EXTRACTION_INSTRUCTION, EXTRACTION_SYSTEM, MATCH_SYSTEM } from "@/lib/ai/prompt";
import type { PreparedInput } from "@/lib/ai/prepare";
import { AiError, type AiProvider, type MatchCandidateLine } from "./types";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic";
  private client: Anthropic;
  constructor(apiKey: string, readonly model: string, private effort: Effort = "medium") {
    this.client = new Anthropic({ apiKey, maxRetries: 2, timeout: 240_000 });
  }

  private blocks(inputs: PreparedInput[]): Anthropic.Beta.BetaContentBlockParam[] {
    const out: Anthropic.Beta.BetaContentBlockParam[] = [];
    inputs.forEach((inp, i) => {
      out.push({ type: "text", text: `File ${i + 1}: ${inp.name}` });
      if (inp.kind === "image") {
        out.push({ type: "image", source: { type: "base64", media_type: inp.mediaType, data: inp.base64 } });
      } else if (inp.kind === "pdf") {
        out.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: inp.base64 } });
      } else {
        out.push({ type: "text", text: inp.text });
      }
    });
    return out;
  }

  private async run<T>(system: string, content: Anthropic.Beta.BetaContentBlockParam[], format: ReturnType<typeof betaZodOutputFormat>): Promise<T> {
    try {
      // Серверний fallback: якщо модель відмовить, запит виконає резервна модель
      const response = await this.client.beta.messages.parse({
        model: this.model,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        max_tokens: 16000,
        system,
        messages: [{ role: "user", content }],
        output_config: { format, effort: this.effort },
      });
      if (response.stop_reason === "refusal") throw new AiError("ai_refused");
      if (response.stop_reason === "max_tokens") throw new AiError("ai_output_truncated");
      if (!response.parsed_output) throw new AiError("ai_invalid_output");
      return response.parsed_output as T;
    } catch (e) {
      if (e instanceof AiError) throw e;
      if (e instanceof Anthropic.AuthenticationError) throw new AiError("ai_auth_failed");
      if (e instanceof Anthropic.RateLimitError) throw new AiError("ai_rate_limited");
      if (e instanceof Anthropic.BadRequestError) throw new AiError("ai_bad_request", e.message);
      if (e instanceof Anthropic.APIConnectionError) throw new AiError("ai_unavailable");
      if (e instanceof Anthropic.APIError) throw new AiError("ai_unavailable", e.message);
      throw e;
    }
  }

  extractInvoice(inputs: PreparedInput[]) {
    return this.run<import("@/lib/ai/schema").Extraction>(
      EXTRACTION_SYSTEM,
      [...this.blocks(inputs), { type: "text", text: EXTRACTION_INSTRUCTION }],
      betaZodOutputFormat(ExtractionSchema),
    );
  }

  matchProducts(lines: MatchCandidateLine[]) {
    return this.run<import("@/lib/ai/schema").MatchResult>(
      MATCH_SYSTEM,
      [{ type: "text", text: JSON.stringify({ lines }) }],
      betaZodOutputFormat(MatchSchema),
    );
  }
}
