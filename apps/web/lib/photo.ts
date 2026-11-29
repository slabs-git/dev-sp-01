import "server-only";
import sharp from "sharp";

/**
 * Uploads larger than this are refused before decoding. Vercel rejects function request bodies over
 * 4.5 MB before our code runs, so the limit stays under that with room for the form fields.
 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const SIZE = 480;
const MIN_SIDE = 160;
const FORMATS = new Set(["jpeg", "png", "webp"]);

export type PhotoResult = { ok: true; image: Buffer } | { ok: false; message: string };

/**
 * Turn an uploaded headshot into the stored image: decoded and re-encoded (so only real images get
 * through), turned upright, cropped to a square around the most interesting region (usually the
 * face), 480 px JPEG. Re-encoding drops EXIF, including any GPS location the camera recorded.
 */
export async function processPhoto(file: File): Promise<PhotoResult> {
  if (file.size === 0) return { ok: false, message: "Choose a photo to upload." };
  if (file.size > MAX_UPLOAD_BYTES)
    return { ok: false, message: "That photo is over 4 MB. Try a smaller one." };
  const input = Buffer.from(await file.arrayBuffer());
  try {
    const img = sharp(input, { limitInputPixels: 40_000_000, animated: false });
    const meta = await img.metadata();
    if (!meta.format || !FORMATS.has(meta.format)) {
      return { ok: false, message: "Use a JPG, PNG or WebP photo." };
    }
    if ((meta.width ?? 0) < MIN_SIDE || (meta.height ?? 0) < MIN_SIDE) {
      return {
        ok: false,
        message: "That photo is very small. Use one at least 160 pixels on each side.",
      };
    }
    const image = await img
      .rotate()
      .resize(SIZE, SIZE, { fit: "cover", position: sharp.strategy.attention })
      .flatten({ background: "#FFFBF4" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    return { ok: true, image };
  } catch {
    return { ok: false, message: "We couldn’t read that file as a photo. Try a JPG or PNG." };
  }
}
