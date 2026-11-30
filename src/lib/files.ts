/** Перевірка завантажуваних файлів: тип за сигнатурою (magic bytes), розмір, кількість. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 МБ
export const MAX_FILES = 10;

export const ALLOWED_TYPES: Record<string, { ext: string; kind: "image" | "pdf" | "excel" }> = {
  "image/jpeg": { ext: "jpg", kind: "image" },
  "image/png": { ext: "png", kind: "image" },
  "image/webp": { ext: "webp", kind: "image" },
  "image/heic": { ext: "heic", kind: "image" },
  "image/heif": { ext: "heif", kind: "image" },
  "application/pdf": { ext: "pdf", kind: "pdf" },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { ext: "xlsx", kind: "excel" },
  "application/vnd.ms-excel": { ext: "xls", kind: "excel" },
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  heic: "image/heic", heif: "image/heif", pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
};

/** Визначає MIME за заявленим типом або розширенням (браузери інколи не передають HEIC/XLSX). */
export function resolveDeclaredMime(name: string, type: string | undefined): string | null {
  const t = (type ?? "").toLowerCase();
  if (t && ALLOWED_TYPES[t]) return t;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TO_MIME[ext] ?? null;
}

/** Визначає реальний тип за першими байтами файлу. */
export function sniffMime(bytes: Uint8Array): string | null {
  const b = bytes;
  const startsWith = (sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v);
  if (startsWith([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"; // %PDF-
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (startsWith([0x66, 0x74, 0x79, 0x70], 4)) {
    const brand = String.fromCharCode(...b.slice(8, 12));
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) return "image/heic";
  }
  if (startsWith([0x50, 0x4b, 0x03, 0x04])) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (startsWith([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return "application/vnd.ms-excel";
  return null;
}

/** Чи сумісний реальний тип із заявленим. */
export function mimeCompatible(declared: string, actual: string | null): boolean {
  if (!actual) return false;
  if (declared === actual) return true;
  const heif = ["image/heic", "image/heif"];
  if (heif.includes(declared) && heif.includes(actual)) return true;
  return false;
}

export function safeFileName(name: string): string {
  const base = name.normalize("NFKC").replace(/[^\p{L}\p{N}._-]+/gu, "_").replace(/_+/g, "_");
  return base.slice(-120) || "file";
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
  const hash = await crypto.subtle.digest("SHA-256", buf as BufferSource);
  return Array.from(new Uint8Array(hash)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
