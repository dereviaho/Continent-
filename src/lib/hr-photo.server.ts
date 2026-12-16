import sharp from "sharp";
import { HR_JPEG_MAX } from "./hr-documents";
import { sniffMime } from "./files";

export async function normalizeHrPhoto(bytes: Buffer) {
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
  const jpeg = await image.rotate().resize({ width: 800, height: 800, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#fff" }).jpeg({ quality: 82 }).toBuffer();
  if (jpeg.length > HR_JPEG_MAX) throw new Error("invalid photo");
  return jpeg;
}
