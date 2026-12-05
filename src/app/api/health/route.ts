import { NextResponse } from "next/server";
import { isAiConfigured, isSupabaseConfigured, isTelegramConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return NextResponse.json({
    ok: true,
    supabase: isSupabaseConfigured(),
    ai: isAiConfigured(req.headers),
    telegram: isTelegramConfigured(),
  });
}
