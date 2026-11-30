"use client";

export class ClientApiError extends Error {
  constructor(public status: number, public code: string, public details?: unknown) {
    super(code);
  }
}

/** Запит до власного API (same-origin, cookies сесії). */
export async function api<T = unknown>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init?.method ?? (init?.body ? "POST" : "GET"),
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
      body: init?.body ? JSON.stringify(init.body) : undefined,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ClientApiError(0, "network");
  }
  const json = (await res.json().catch(() => ({}))) as { error?: string; details?: unknown };
  if (!res.ok) throw new ClientApiError(res.status, json.error ?? "internal_error", json.details);
  return json as T;
}

/** Текст помилки з урахуванням перекладів err.* */
export function errorText(t: (k: string, v?: Record<string, string | number>) => string, e: unknown): string {
  if (e instanceof ClientApiError) {
    if (e.code === "network") return t("err.network");
    const key = `err.${e.code}`;
    const d = typeof e.details === "string" ? e.details : "";
    const text = t(key, { d });
    return text === key ? `${t("common.error")}: ${e.code}` : text;
  }
  return t("err.internal_error");
}

export function newIdempotencyKey() {
  return crypto.randomUUID();
}
