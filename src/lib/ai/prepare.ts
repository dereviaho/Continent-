import "server-only";
import sharp from "sharp";
import ExcelJS from "exceljs";

export type PreparedInput =
  | { kind: "image"; mediaType: "image/jpeg" | "image/png" | "image/webp"; base64: string; name: string }
  | { kind: "pdf"; base64: string; name: string }
  | { kind: "text"; text: string; name: string };

export class PrepareError extends Error {
  constructor(public code: string, message?: string) {
    super(message ?? code);
  }
}

const MAX_IMAGE_SIDE = 2400;

async function heicToJpeg(buf: Buffer): Promise<Buffer> {
  const { default: convert } = await import("heic-convert");
  const out = await convert({ buffer: new Uint8Array(buf), format: "JPEG", quality: 0.9 });
  return Buffer.from(out as unknown as ArrayBuffer);
}

/** Зображення → JPEG з обмеженням розміру (EXIF-орієнтація враховується). */
async function normalizeImage(buf: Buffer, mime: string): Promise<Buffer> {
  let input = buf;
  if (mime === "image/heic" || mime === "image/heif") input = await heicToJpeg(buf);
  return sharp(input, { failOn: "none" })
    .rotate()
    .resize({ width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
}

async function excelToText(buf: Buffer): Promise<string> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const parts: string[] = [];
  wb.eachSheet((ws) => {
    parts.push(`### Sheet: ${ws.name}`);
    let rows = 0;
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (rows++ > 3000) return;
      const values = (row.values as unknown[]).slice(1).map((v) => {
        if (v === null || v === undefined) return "";
        if (v instanceof Date) return v.toISOString().slice(0, 10);
        if (typeof v === "object") {
          const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] };
          if (o.result !== undefined) return String(o.result);
          if (o.richText) return o.richText.map((r) => r.text).join("");
          if (o.text !== undefined) return String(o.text);
          return "";
        }
        return String(v);
      });
      parts.push(values.map((s) => s.replace(/\t|\n/g, " ")).join("\t"));
    });
  });
  return parts.join("\n");
}

export async function prepareFile(buf: Buffer, mime: string, name: string): Promise<PreparedInput> {
  if (mime.startsWith("image/")) {
    const jpeg = await normalizeImage(buf, mime);
    return { kind: "image", mediaType: "image/jpeg", base64: jpeg.toString("base64"), name };
  }
  if (mime === "application/pdf") {
    if (buf.length > 30 * 1024 * 1024) throw new PrepareError("file_too_large");
    return { kind: "pdf", base64: buf.toString("base64"), name };
  }
  if (mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
    const text = await excelToText(buf);
    if (!text.trim()) throw new PrepareError("empty_document");
    return { kind: "text", text: `Spreadsheet file "${name}" (tab-separated):\n${text}`, name };
  }
  if (mime === "application/vnd.ms-excel") {
    throw new PrepareError("xls_not_supported", "Старий формат XLS: збережіть файл як XLSX або PDF");
  }
  throw new PrepareError("unsupported_type");
}
