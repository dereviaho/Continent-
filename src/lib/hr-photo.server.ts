import sharp from "sharp";
import { HR_DOC_JPEG_MAX, HR_JPEG_MAX } from "./hr-documents";
import { sniffMime } from "./files";

export async function normalizeHrPhoto(bytes: Buffer, document = false) {
  const cap = 26_000_000;
  let image = sharp(bytes, { limitInputPixels: cap, failOn: "warning" });
  const meta = await image.metadata();
  if (!["jpeg", "png", "webp", "heif"].includes(meta.format ?? "") || (meta.pages ?? 1) !== 1 ||
      !meta.width || !meta.height || meta.width * meta.height > cap) throw new Error("invalid photo");
  if (meta.format === "heif" && sniffMime(bytes) === "image/heic") {
    const { default: convert } = await import("heic-convert");
    const png = await convert({ buffer: new Uint8Array(bytes), format: "PNG" });
    image = sharp(Buffer.from(png), { limitInputPixels: cap, failOn: "warning" });
  }
  const side = document ? 2400 : 800;
  const normalized = image.rotate().resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#fff" });
  const maxBytes = document ? HR_DOC_JPEG_MAX : HR_JPEG_MAX;
  for (const quality of document ? [87, 78, 68] : [82]) {
    const jpeg = await normalized.clone().jpeg({ quality }).toBuffer();
    if (jpeg.length <= maxBytes) return jpeg;
  }
  throw new Error("invalid photo");
}
