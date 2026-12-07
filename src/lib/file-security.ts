/**
 * Security helper to validate image file types and magic bytes.
 */

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

export function validateImageBuffer(buffer: Buffer): { valid: boolean; extension: string; mime: string } {
  if (buffer.length < 12) {
    return { valid: false, extension: "", mime: "" };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, extension: "jpg", mime: "image/jpeg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, extension: "png", mime: "image/png" };
  }

  // WebP: RIFF ... WEBP
  // bytes 0-3: 'RIFF', bytes 8-11: 'WEBP'
  const riff = buffer.subarray(0, 4).toString("ascii");
  const webp = buffer.subarray(8, 12).toString("ascii");
  if (riff === "RIFF" && webp === "WEBP") {
    return { valid: true, extension: "webp", mime: "image/webp" };
  }

  // HEIC/HEIF: offset 4 ftypheic or similar
  const ftyp = buffer.subarray(4, 8).toString("ascii");
  if (ftyp === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii");
    if (["heic", "heix", "mif1", "msf1", "hevc"].includes(brand)) {
      return { valid: true, extension: "heic", mime: "image/heic" };
    }
  }

  return { valid: false, extension: "", mime: "" };
}

export function validateMediaBuffer(buffer: Buffer): {
  valid: boolean;
  mediaType: "photo" | "video";
  extension: string;
  mime: string;
} {
  if (buffer.length < 12) {
    return { valid: false, mediaType: "photo", extension: "", mime: "" };
  }

  // Check image first
  const img = validateImageBuffer(buffer);
  if (img.valid) {
    return { valid: true, mediaType: "photo", extension: img.extension, mime: img.mime };
  }

  // MP4 / MOV (ISO Base Media File Format)
  const ftyp = buffer.subarray(4, 8).toString("ascii");
  if (ftyp === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii");
    if (brand.startsWith("qt")) {
      return { valid: true, mediaType: "video", extension: "mov", mime: "video/quicktime" };
    }
    return { valid: true, mediaType: "video", extension: "mp4", mime: "video/mp4" };
  }

  // WebM: starts with 0x1A 0x45 0xDF 0xA3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { valid: true, mediaType: "video", extension: "webm", mime: "video/webm" };
  }

  return { valid: false, mediaType: "photo", extension: "", mime: "" };
}

export function isAllowedMimeType(mime: string): boolean {
  return ALLOWED_MIME_TYPES.has(mime.toLowerCase());
}

/** Photos are compressed in the browser first, so a real one is far below this. */
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
/**
 * Videos are limited by duration (MAX_VIDEO_SECONDS, checked in the browser), not size:
 * a 30s 4K clip from a recent phone can pass 200MB. This cap only stops absurd files.
 */
export const MAX_VIDEO_BYTES = 600 * 1024 * 1024;
/** Longest video clip a Guest may share. */
export const MAX_VIDEO_SECONDS = 30;

export function maxUploadBytes(mediaType: "photo" | "video"): number {
  return mediaType === "video" ? MAX_VIDEO_BYTES : MAX_PHOTO_BYTES;
}

export function fileTooLargeError(mediaType: "photo" | "video"): string {
  return mediaType === "video"
    ? `O vídeo é grande demais. Vídeos podem ter até ${MAX_VIDEO_SECONDS} segundos.`
    : "A foto é grande demais. Tente enviar novamente.";
}

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heic",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

export function extensionForMime(mime: string): string | null {
  return EXTENSION_BY_MIME[mime.toLowerCase().split(";")[0].trim()] ?? null;
}

export function mimeForFilename(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  return MIME_BY_EXTENSION[ext] || "application/octet-stream";
}
