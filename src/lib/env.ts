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
  telegramToken: opt("TELEGRAM_BOT_TOKEN"),
  telegramWebhookSecret: opt("TELEGRAM_WEBHOOK_SECRET"),
  demoMode: opt("NEXT_PUBLIC_DEMO_MODE") === "true",
  demoPassword: opt("DEMO_PASSWORD"),
  setupToken: opt("SETUP_TOKEN"),
};

export function isSupabaseConfigured() {
  return Boolean(env.supabaseUrl && env.supabaseAnonKey);
}

export function isAiConfigured() {
  if (env.aiProvider === "openai") return Boolean(env.openaiKey);
  return Boolean(env.anthropicKey);
}

export function isTelegramConfigured() {
  return Boolean(env.telegramToken);
}
