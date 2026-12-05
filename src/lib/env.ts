import "server-only";

/** Серверні змінні середовища. Секрети ніколи не передаються в браузер. */
function opt(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export const env = {
  supabaseUrl: opt("NEXT_PUBLIC_SUPABASE_URL") ?? "",
  supabaseAnonKey: opt("NEXT_PUBLIC_SUPABASE_ANON_KEY") ?? "",
  serviceRoleKey: opt("SUPABASE_SERVICE_ROLE_KEY"),
  appUrl: opt("APP_URL") ?? opt("NEXT_PUBLIC_APP_URL"),
  aiProvider: (opt("AI_PROVIDER") ?? "anthropic").toLowerCase(),
  aiModel: opt("AI_MODEL"),
  anthropicKey: opt("ANTHROPIC_API_KEY"),
  openaiKey: opt("OPENAI_API_KEY"),
  gatewayToken: opt("VERCEL_OIDC_TOKEN"),
  telegramToken: opt("TELEGRAM_BOT_TOKEN"),
  telegramWebhookSecret: opt("TELEGRAM_WEBHOOK_SECRET"),
  demoMode: opt("NEXT_PUBLIC_DEMO_MODE") === "true",
  demoPassword: opt("DEMO_PASSWORD"),
  setupToken: opt("SETUP_TOKEN"),
};

export function isSupabaseConfigured() {
  return Boolean(env.supabaseUrl && env.supabaseAnonKey);
}

/** On Vercel a fresh workload token is injected in each function request.
 * Only local development uses the environment value pulled by Vercel CLI. */
export function getGatewayToken(headers?: Headers) {
  return process.env.VERCEL === "1"
    ? headers?.get("x-vercel-oidc-token")?.trim() || undefined
    : env.gatewayToken;
}

export function isAiConfigured(headers?: Headers) {
  if (env.aiProvider === "vercel_gateway") {
    const validModel = env.aiModel?.match(/^[a-z0-9_-]+\/[a-z0-9_.-]+$/i);
    return Boolean(validModel && (headers ? getGatewayToken(headers) : process.env.VERCEL === "1" || env.gatewayToken));
  }
  if (env.aiProvider === "openai") return Boolean(env.openaiKey);
  return Boolean(env.anthropicKey);
}

export function isTelegramConfigured() {
  return Boolean(env.telegramToken);
}
