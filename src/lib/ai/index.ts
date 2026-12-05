import "server-only";
import { env, getGatewayToken, isAiConfigured } from "@/lib/env";
import { AnthropicProvider } from "./providers/anthropic";
import { OpenAIProvider } from "./providers/openai";
import type { AiProvider } from "./providers/types";

export const DEFAULT_MODELS: Record<string, string> = {
  anthropic: "claude-opus-5-5",
  openai: "gpt-5",
};

/** Провайдер обирається змінною AI_PROVIDER на сервері. Ключі — лише на сервері. */
export function getAiProvider(requestGatewayToken?: string): AiProvider | null {
  if (!isAiConfigured()) return null;
  const effort = (process.env.AI_EFFORT as "low" | "medium" | "high" | undefined) ?? "medium";
  if (env.aiProvider === "vercel_gateway") {
    // This opt-in uses short-lived Vercel OIDC, not a provider key.
    const token = requestGatewayToken ?? getGatewayToken();
    return token ? new OpenAIProvider(token, env.aiModel!, "vercel_gateway") : null;
  }
  if (env.aiProvider === "openai") {
    return new OpenAIProvider(env.openaiKey!, env.aiModel ?? DEFAULT_MODELS.openai);
  }
  return new AnthropicProvider(env.anthropicKey!, env.aiModel ?? DEFAULT_MODELS.anthropic, effort);
}

export function aiStatus() {
  return {
    configured: isAiConfigured(),
    provider: env.aiProvider,
    model: env.aiModel ?? DEFAULT_MODELS[env.aiProvider] ?? "—",
    demoFallback: env.demoMode && !isAiConfigured(),
  };
}
