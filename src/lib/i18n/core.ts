import { LOCALES, messages, type Locale, type MessageKey } from "./messages";

export type TFunction = (key: MessageKey | string, vars?: Record<string, string | number>) => string;

const IDX: Record<Locale, 0 | 1 | 2> = { uk: 0, ru: 1, en: 2 };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

export function translate(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  const entry = (messages as Record<string, readonly string[]>)[key];
  let text = entry ? entry[IDX[locale]] : key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
}

export function makeT(locale: Locale): TFunction {
  return (key, vars) => translate(locale, key, vars);
}

/** Назва категорії: системні — перекладаються, власні — як є. */
export function categoryName(t: TFunction, code: string | null | undefined, name: string | null | undefined) {
  if (code && (messages as Record<string, unknown>)[`cat.${code}`]) return t(`cat.${code}`);
  return name ?? "—";
}

export { LOCALES, type Locale, type MessageKey };
