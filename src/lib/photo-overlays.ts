import { Mea_Culpa } from "next/font/google";

/**
 * Wedding overlays burned into a filtered Photo (client only): the couple's names in the
 * invitation's script, a watercolor peony from it and the couple's "CS" monogram. Drawn after the
 * color recipe of the Photo Filter; the unfiltered original stays clean.
 */

// Same script as the invitation and the table cards
const script = Mea_Culpa({ subsets: ["latin"], weight: "400", display: "swap" });

import type { PhotoOverlayId as OverlayId } from "./photo-filters";

const OLIVE = "#4f5132";

interface OverlayAssets {
  sprig: HTMLImageElement;
  monogram: HTMLImageElement;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });
}

/** "'Mea Culpa', 'Mea Culpa Fallback'" → "'Mea Culpa'" */
const primaryFamily = (family: string) => family.split(",")[0].trim();

let assetsPromise: Promise<OverlayAssets> | null = null;
/** Fonts and peonies, fetched once and only when a wedding filter is first drawn. */
function loadAssets(): Promise<OverlayAssets> {
  assetsPromise ??= (async () => {
    const [sprig, monogram] = await Promise.all([
      loadImage("/table-card/corner-peony-sprig.webp"),
      // The couple's "CS" monogram (black artwork, recolored when drawn)
      loadImage("/photo-overlays/cs-monogram.svg"),
      // Only the real face: next/font's local() fallback face makes load() reject
      document.fonts.load(`40px ${primaryFamily(script.style.fontFamily)}`),
    ]);
    return { sprig, monogram };
  })();
  // A failed load (e.g. offline) may be retried on the next draw
  assetsPromise.catch(() => (assetsPromise = null));
  return assetsPromise;
}

/** Starts fetching fonts and peonies ahead of time, so the first wedding render is quick. */
export function preloadOverlayAssets() {
  void loadAssets().catch(() => {});
}

/** "Caio & Sarah" in the invitation's script, with the smaller raised ampersand of the invitation. */
function drawScriptTitle(
  ctx: CanvasRenderingContext2D,
  title: string,
  centerX: number,
  baselineY: number,
  size: number,
  fill: string,
  shadow?: { color: string; blur: number }
) {
  const family = script.style.fontFamily;
  const parts = title.split(/(&)/).map((p) => (p === "&" ? p : p.trim())).filter(Boolean);
  const fontFor = (part: string) => `${part === "&" ? size * 0.55 : size}px ${family}`;
  const gapFor = (part: string) => (part === "&" ? size * 0.22 : 0);

  const widths = parts.map((part) => {
    ctx.font = fontFor(part);
    return ctx.measureText(part).width + 2 * gapFor(part);
  });
  let x = centerX - widths.reduce((a, b) => a + b, 0) / 2;

  ctx.save();
  ctx.fillStyle = fill;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  if (shadow) {
    ctx.shadowColor = shadow.color;
    ctx.shadowBlur = shadow.blur;
  }
  parts.forEach((part, i) => {
    ctx.font = fontFor(part);
    ctx.fillText(part, x + gapFor(part), part === "&" ? baselineY - size * 0.12 : baselineY);
    x += widths[i];
  });
  ctx.restore();
}

function drawImageWidth(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, width: number) {
  const height = (img.naturalHeight / img.naturalWidth) * width;
  ctx.drawImage(img, x, y, width, height);
  return height;
}

/** `img` (dark artwork on transparency) painted in a single `color`, at `height` px tall. */
function tinted(img: HTMLImageElement, height: number, color: string): HTMLCanvasElement {
  const ratio = (img.naturalWidth || img.width) / (img.naturalHeight || img.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(height * ratio));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

/** A new canvas: `source` with a solid border (the Polaroid paper). */
function withBorder(source: HTMLCanvasElement, sides: { top: number; right: number; bottom: number; left: number }, color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(source.width + sides.left + sides.right);
  canvas.height = Math.round(source.height + sides.top + sides.bottom);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, Math.round(sides.left), Math.round(sides.top));
  return canvas;
}

/**
 * Draws a wedding overlay on a filtered photo. Returns the canvas to encode: the same
 * one, or a larger one for overlays that add a border.
 */
export async function applyOverlay(canvas: HTMLCanvasElement, overlayId: OverlayId, title: string): Promise<HTMLCanvasElement> {
  const { sprig, monogram } = await loadAssets();
  const w = canvas.width;
  const h = canvas.height;
  // Everything is sized from the short side, so portrait and landscape look alike
  const u = Math.min(w, h) / 100;
  const ctx = canvas.getContext("2d")!;
  const softShadow = { color: "rgba(0, 0, 0, 0.45)", blur: 2.2 * u };

  switch (overlayId) {
    case "assinatura": {
      drawScriptTitle(ctx, title, w / 2, h - 6.5 * u, 11 * u, "#ffffff", softShadow);
      return canvas;
    }

    case "polaroid": {
      const side = 4.5 * u;
      const band = 23 * u;
      const framed = withBorder(canvas, { top: side, right: side, bottom: band, left: side }, "#fbfaf6");
      const fctx = framed.getContext("2d")!;
      const bandMiddle = framed.height - band / 2;
      drawScriptTitle(fctx, title, framed.width / 2, bandMiddle + 3.5 * u, 11.5 * u, OLIVE);
      const sprigWidth = 15 * u;
      const sprigHeight = (sprig.naturalHeight / sprig.naturalWidth) * sprigWidth;
      drawImageWidth(fctx, sprig, framed.width - side - sprigWidth, framed.height - sprigHeight - 1.5 * u, sprigWidth);
      return framed;
    }

    case "monograma": {
      // The "CS" monogram at the bottom, between hairlines like the invitation's date row
      const mark = tinted(monogram, 15 * u, "#ffffff");
      const x = (w - mark.width) / 2;
      const y = h - 6.5 * u - mark.height;
      ctx.save();
      ctx.shadowColor = softShadow.color;
      ctx.shadowBlur = softShadow.blur;
      ctx.drawImage(mark, x, y);
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      const lineY = y + mark.height / 2;
      const lineWidth = 14 * u;
      const gap = 4 * u;
      ctx.fillRect(x - gap - lineWidth, lineY, lineWidth, 0.25 * u);
      ctx.fillRect(x + mark.width + gap, lineY, lineWidth, 0.25 * u);
      ctx.restore();
      return canvas;
    }

  }
}
