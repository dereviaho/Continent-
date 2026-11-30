import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/**
 * Сервісний клієнт (обходить RLS). Використовувати ЛИШЕ на сервері й лише після
 * явної перевірки прав користувача (див. src/lib/auth.ts).
 */
export function createAdminClient() {
  if (!env.serviceRoleKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured");
  return createClient(env.supabaseUrl, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
