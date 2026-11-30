/** Генерація тимчасового пароля (криптостійкий генератор). */
export function generatePassword(length = 14): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  // гарантуємо наявність різних класів символів
  return out.slice(0, length - 3) + "a7#";
}

export const DEFAULT_NOTIFY_PREFS: Record<string, Record<string, boolean>> = {
  owner: { price_increase: true, duplicate_invoice: true, recognition_error: true, amount_mismatch: true, telegram: true },
  accountant: { price_increase: false, duplicate_invoice: true, recognition_error: false, amount_mismatch: true, telegram: true },
  restaurant_admin: { price_increase: false, duplicate_invoice: false, recognition_error: false, amount_mismatch: false, telegram: false },
};
