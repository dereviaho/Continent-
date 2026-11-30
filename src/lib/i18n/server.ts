import "server-only";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth";
import { isLocale, makeT, type Locale } from "./core";

export const LOCALE_COOKIE = "cc_locale";

export async function getLocale(): Promise<Locale> {
  const c = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(c)) return c;
  const s = await getSession().catch(() => null);
  return s?.locale ?? "uk";
}

export async function getT() {
  const locale = await getLocale();
  return { t: makeT(locale), locale };
}
