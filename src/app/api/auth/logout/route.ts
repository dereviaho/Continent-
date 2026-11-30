import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertSameOrigin, errorResponse } from "@/lib/api";

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const supabase = await createClient();
    await supabase.auth.signOut();
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
