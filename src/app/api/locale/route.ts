import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE } from "@/lib/i18n/server";
import { isLocale } from "@/lib/i18n/core";
import { assertSameOrigin, errorResponse } from "@/lib/api";

/** Зміна мови для неавторизованих сторінок (вхід). */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const { locale } = (await req.json().catch(() => ({}))) as { locale?: string };
    if (!isLocale(locale)) return NextResponse.json({ error: "validation_error" }, { status: 422 });
    const res = NextResponse.json({ ok: true });
    res.cookies.set(LOCALE_COOKIE, locale, { path: "/", maxAge: 31536000, sameSite: "lax" });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
