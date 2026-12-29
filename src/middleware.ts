import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { hrPathAllowed, isHrOnly, collectionPathAllowed, isCollectionOnly, isMarketOnly, marketPathAllowed } from "@/lib/hr-scope";

const PUBLIC_PATHS = ["/login", "/hr-activate", "/api/hr-activate", "/setup", "/offline", "/api/auth/login", "/api/locale", "/api/telegram/webhook", "/api/setup", "/api/health", "/api/profit-sync/cron"];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

  if (!url || !key) {
    if (isPublic) return response;
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Перевірка JWT на сервері Supabase (не лише локальне декодування cookie)
  const { data: { user } } = await supabase.auth.getUser();

  const marketOnly=user&&isMarketOnly(user.app_metadata);
  const collectionOnly = user && isCollectionOnly(user.app_metadata);
  if (user && ((marketOnly&&!marketPathAllowed(path)) || (collectionOnly && !collectionPathAllowed(path)) || (isHrOnly(user.app_metadata) && !hrPathAllowed(path)))) {
    const restricted = path.startsWith("/api/")
      ? NextResponse.json({ error: "forbidden" }, { status: 403 })
      : NextResponse.redirect(new URL(marketOnly?"/market-procurement":collectionOnly ? "/collection" : "/documentation", request.url));
    for (const c of response.cookies.getAll()) restricted.cookies.set(c);
    restricted.headers.set("Cache-Control", "private, no-store");
    return restricted;
  }
  if (!user && !isPublic) {
    if (path.startsWith("/api/")) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    const login = new URL("/login", request.url);
    if (path !== "/") login.searchParams.set("next", path);
    return NextResponse.redirect(login);
  }
  // Сторінка входу сама перенаправляє користувача з доступним профілем (див. src/app/login/page.tsx).
  // Тут цього не робимо: якщо вхід виконано, а профіль недоступний, це створювало б цикл / ↔ /login.
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icons/|sw.js|manifest.webmanifest|icon.png|favicon.ico|robots.txt).*)"],
};
