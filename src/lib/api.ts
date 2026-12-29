import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession, type SessionUser } from "@/lib/auth";
import { can, type Capability } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";

export class ApiError extends Error {
  constructor(public status: number, public code: string, public details?: unknown) {
    super(code);
  }
}

type Ctx<P> = { params: Promise<P> };

/**
 * Обгортка для API Routes: перевірка сесії, прав, CSRF (Origin), rate limit, уніфіковані помилки.
 */
export function apiRoute<P = Record<string, string>>(
  opts: { capability?: Capability; rateLimit?: { limit: number; windowSec: number; key?: string }; public?: boolean },
  handler: (req: NextRequest, ctx: { session: SessionUser; params: P }) => Promise<Response | unknown>,
) {
  return async (req: NextRequest, context: Ctx<P>) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") assertSameOrigin(req);
      const session = await getSession();
      if (!session) throw new ApiError(401, "unauthorized");
      if (session.role === "market_buyer" && opts.capability !== "manageMarketPurchases") throw new ApiError(403,"forbidden");
      if (session.role === "collection_editor" && opts.capability !== "manageCollection" && opts.capability !== "exportCollection") throw new ApiError(403, "forbidden");
      if (session.role === "hr_editor" && opts.capability !== "viewHrPreview" && opts.capability !== "manageCollection" && opts.capability !== "exportCollection") throw new ApiError(403, "forbidden");
      if (opts.capability && !can(session.role, opts.capability)) throw new ApiError(403, "forbidden");
      if (opts.rateLimit) {
        await enforceRateLimit(`${opts.rateLimit.key ?? new URL(req.url).pathname.split("/").slice(0, 3).join("/")}:${session.id}`,
          opts.rateLimit.limit, opts.rateLimit.windowSec);
      }
      const params = (await context.params) as P;
      const result = await handler(req, { session, params });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function errorResponse(e: unknown) {
  if (e instanceof ApiError) {
    return NextResponse.json({ error: e.code, details: e.details }, { status: e.status });
  }
  if (e instanceof z.ZodError) {
    return NextResponse.json({ error: "validation_error", details: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 422 });
  }
  console.error("[api]", e);
  return NextResponse.json({ error: "internal_error" }, { status: 500 });
}

/** Захист від CSRF: запити, що змінюють дані, мають надходити з того ж origin. */
export function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) {
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") throw new ApiError(403, "bad_origin");
    return;
  }
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError(403, "bad_origin");
  }
  const allowed = new Set([host, env.appUrl ? new URL(env.appUrl).host : null].filter(Boolean));
  if (!allowed.has(originHost)) throw new ApiError(403, "bad_origin");
}

export async function enforceRateLimit(key: string, limit: number, windowSec: number) {
  if (!env.serviceRoleKey) return;
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("check_rate_limit", { p_key: key, p_limit: limit, p_window_seconds: windowSec });
  if (error) {
    console.error("[rate-limit]", error.message);
    return;
  }
  if (data === false) throw new ApiError(429, "rate_limited");
}

export async function parseJson<T extends z.ZodType>(req: NextRequest, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  if (text.length > 2_000_000) throw new ApiError(413, "payload_too_large");
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, "invalid_json");
  }
  return schema.parse(body);
}

/** Перетворення помилок Postgres/RPC у зрозумілі коди. */
export function dbError(error: { message: string; code?: string; details?: string | null } | null): never {
  if (!error) throw new ApiError(500, "internal_error");
  const known = [
    "duplicate_invoice", "version_conflict", "invoice_not_found", "forbidden_edit_confirmed", "invoice_is_processing",
    "invoice_number_required", "invoice_date_required", "invoice_date_invalid", "supplier_required", "edrpou_invalid",
    "items_required", "too_many_items", "item_name_required", "item_quantity_invalid", "item_price_invalid",
    "product_not_found", "total_less_than_paid", "payment_requires_confirmed_invoice", "payment_exceeds_debt",
    "merge_incompatible_units", "merge_profit_code_source", "profit_code_unknown", "profit_code_mismatch", "invalid_status", "same_product", "forbidden", "not_authenticated",
  ];
  const code = known.find((k) => error.message.includes(k));
  if (code) {
    const status = code === "duplicate_invoice" || code === "version_conflict" ? 409
      : code.startsWith("forbidden") || code === "not_authenticated" ? 403
      : code.endsWith("not_found") ? 404 : 422;
    throw new ApiError(status, code, error.details ?? undefined);
  }
  if (error.code === "42501") throw new ApiError(403, "forbidden");
  if (error.code === "23505" && error.message.includes("products_org_profit_code_uq")) {
    throw new ApiError(409, "profit_code_exists");
  }
  if (error.code === "23505") throw new ApiError(409, "already_exists");
  if (error.code === "23514" || error.code === "22P02") throw new ApiError(422, "validation_error", error.message);
  console.error("[db]", error);
  throw new ApiError(500, "internal_error");
}

export const uuid = z.string().uuid();
