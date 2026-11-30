/** Те саме, що SQL-функція public.normalize_text(). */
export function normalizeText(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[ʼ’'`"«»„“”]/g, "")
    .replace(/[^a-z0-9а-яіїєґ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeEdrpou(input: string | null | undefined): string | null {
  if (!input) return null;
  const digits = input.replace(/\D/g, "");
  return /^\d{8,10}$/.test(digits) ? digits : null;
}

/** Нормалізація одиниць виміру до канонічного вигляду. */
const UNIT_MAP: Record<string, string> = {
  "кг": "кг", "kg": "кг", "кіло": "кг", "килограмм": "кг", "кілограм": "кг",
  "г": "г", "гр": "г", "g": "г", "грам": "г", "грамм": "г",
  "л": "л", "l": "л", "літр": "л", "литр": "л", "lt": "л",
  "мл": "мл", "ml": "мл",
  "шт": "шт", "pcs": "шт", "pc": "шт", "штук": "шт", "штука": "шт", "ед": "шт", "од": "шт",
  "уп": "уп", "упак": "уп", "упаковка": "уп", "pack": "уп",
  "ящ": "ящ", "ящик": "ящ", "box": "ящ",
  "пл": "пл", "пляш": "пл", "бут": "пл", "бутылка": "пл", "пляшка": "пл", "btl": "пл",
  "бан": "бан", "банка": "бан",
  "пач": "пач", "пачка": "пач",
};

export function normalizeUnit(input: string | null | undefined): string {
  const n = normalizeText(input).replace(/\s/g, "").replace(/\.$/, "");
  if (!n) return "шт";
  return UNIT_MAP[n] ?? n.slice(0, 20);
}
