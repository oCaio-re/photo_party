import { PHOTO_FILTERS, applyPhotoFilter, type PhotoFilterId } from "./photo-filters";
import { applyOverlay } from "./photo-overlays";

/**
 * Client-side image normalization: phone photos (15-25MB) are downscaled and re-encoded
 * as WebP (JPEG where the browser can't encode WebP) before upload.
 * - The unfiltered original (the Host's download): 2048px at 85%, ~400-700KB.
 * - The filtered copy shown in the gallery and on the big screen: 1920px at 80%, ~250-400KB.
 */

const DEFAULT_MAX_DIMENSION = 2048;
const DEFAULT_QUALITY = 0.85;
export const DISPLAY_MAX_DIMENSION = 1920;
export const DISPLAY_QUALITY = 0.8;

let webpEncodeSupported: boolean | null = null;
/** Safari can't encode WebP: asking for it there wastes a slow PNG encode before the JPEG one. */
function canEncodeWebp(): boolean {
  if (webpEncodeSupported === null) {
    const probe = document.createElement("canvas");
    probe.width = probe.height = 1;
    webpEncodeSupported = probe.toDataURL("image/webp").startsWith("data:image/webp");
  }
  return webpEncodeSupported;
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      // decode() finishes decoding off the main thread, so drawing it later doesn't freeze the page
      img
        .decode()
        .catch(() => undefined)
        .then(() => {
          URL.revokeObjectURL(url);
          resolve(img);
        });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image for processing"));
    };
    img.src = url;
  });
}

function drawScaled(source: CanvasImageSource, srcW: number, srcH: number, maxDimension: number): HTMLCanvasElement {
  const ratio = Math.min(1, maxDimension / Math.max(srcW, srcH));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(srcW * ratio));
  canvas.height = Math.max(1, Math.round(srcH * ratio));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not initialize canvas context");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Decodes a photo into a canvas no larger than `maxDimension` on its longest side. */
export async function loadPhotoCanvas(file: Blob, maxDimension = DEFAULT_MAX_DIMENSION): Promise<HTMLCanvasElement> {
  const img = await loadImage(file);
  return drawScaled(img, img.naturalWidth || img.width, img.naturalHeight || img.height, maxDimension);
}

/** A copy of `base` (optionally scaled down) with a Photo Filter applied. */
export function filteredCopy(base: HTMLCanvasElement, filterId: PhotoFilterId, maxDimension = Infinity): HTMLCanvasElement {
  const canvas = drawScaled(base, base.width, base.height, maxDimension);
  applyPhotoFilter(canvas.getContext("2d")!, canvas.width, canvas.height, filterId);
  return canvas;
}

/**
 * `filteredCopy` plus the Photo Filter's wedding overlay (names, frame, peonies), if it has
 * one. The result can be larger than `base` for overlays that add a border.
 */
export async function renderFiltered(
  base: HTMLCanvasElement,
  filterId: PhotoFilterId,
  eventTitle: string,
  maxDimension = Infinity
): Promise<HTMLCanvasElement> {
  const canvas = filteredCopy(base, filterId, maxDimension);
  const overlay = PHOTO_FILTERS.find((f) => f.id === filterId)?.overlay;
  return overlay ? applyOverlay(canvas, overlay, eventTitle) : canvas;
}

/** Encodes a canvas as WebP, or JPEG where WebP encoding is unsupported. */
export function canvasToBlob(canvas: HTMLCanvasElement, quality = DEFAULT_QUALITY): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (!canEncodeWebp()) {
      canvas.toBlob((jpeg) => (jpeg ? resolve(jpeg) : reject(new Error("Canvas compression failed"))), "image/jpeg", quality);
      return;
    }
    canvas.toBlob(
      (webp) => {
        // Safari ignores the WebP request and hands back PNG; JPEG is far smaller then
        if (webp && webp.type === "image/webp") return resolve(webp);
        canvas.toBlob(
          (jpeg) => (jpeg ? resolve(jpeg) : reject(new Error("Canvas compression failed"))),
          "image/jpeg",
          quality
        );
      },
      "image/webp",
      quality
    );
  });
}
