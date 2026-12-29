import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { assertSameOrigin, enforceRateLimit, errorResponse, ApiError } from "@/lib/api";
import { loadProfile } from "@/lib/auth";

const schema = z.object({ email: z.string().trim().toLowerCase().email().max(200), password: z.string().min(1).max(200) });

/** Вхід з обмеженням кількості спроб (за IP та за email). */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const body = schema.parse(await req.json().catch(() => ({})));
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
    await enforceRateLimit(`login-ip:${ip}`, 20, 300);
    await enforceRateLimit(`login-email:${body.email}`, 8, 300);
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email: body.email, password: body.password });
    if (error || !data.user) throw new ApiError(401, "invalid_credentials");
    const { status, session } = await loadProfile(supabase, data.user.id, data.user);
    if (status !== "ok" || !session) {
      // вхід виконано, але працювати не можна — завершуємо сесію, щоб не було циклу перенаправлень
      await supabase.auth.signOut();
      throw new ApiError(403, status === "inactive" ? "inactive" : "not_configured", status);
    }
    if (session.role !== "hr_editor" && session.role !== "collection_editor" && session.role !== "market_buyer") await supabase.rpc("log_action", { p_action: "login", p_entity: "auth", p_entity_id: data.user.id });
    const res = NextResponse.json({ ok: true });
    res.cookies.set("cc_locale", session.locale, { path: "/", maxAge: 31536000, sameSite: "lax" });
    return res;
  } catch (e) {
    if (e instanceof z.ZodError) return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
    return errorResponse(e);
  }
}
