/**
 * Photo Filters a Guest can pick before sharing. Applied on a canvas, pixel by pixel
 * (canvas `ctx.filter` is missing on iOS Safari), so the shared file looks the same
 * everywhere. The unfiltered original is uploaded alongside it for the Host's download.
 */

export type PhotoFilterId =
  | "original"
  | "casal"
  | "polaroid"
  | "monograma"
  | "analogico"
  | "dourado"
  | "rose"
  | "suave"
  | "vivido"
  | "brisa"
  | "sepia"
  | "pb"
  | "noir";

/** Wedding element drawn over the photo after its colors (see lib/photo-overlays) */
export type PhotoOverlayId = "assinatura" | "polaroid" | "monograma";

interface FilterRecipe {
  /** Grayscale before the rest of the recipe */
  mono?: boolean;
  /** 1 = unchanged, 0 = gray, >1 = punchier colors */
  saturation?: number;
  /** 1 = unchanged, pivots on mid gray */
  contrast?: number;
  /** Added to every channel, -255..255 */
  brightness?: number;
  /** Per-channel multiplier, then offset: color casts */
  multiply?: [number, number, number];
  offset?: [number, number, number];
  /** Lifts the blacks to this level (0..255) for a matte, faded look */
  fade?: number;
  /** Film grain amplitude, 0..30 */
  grain?: number;
  /** Darkened corners, 0..1 */
  vignette?: number;
}

export const PHOTO_FILTERS: Array<{
  id: PhotoFilterId;
  name: string;
  recipe: FilterRecipe | null;
  overlay?: PhotoOverlayId;
}> = [
  { id: "original", name: "Original", recipe: null },
  // Wedding filters: the invitation's colors and script, its peonies and the couple's monogram
  {
    id: "casal",
    name: "Caio & Sarah",
    recipe: { saturation: 1.06, contrast: 1.04, multiply: [1.06, 1.0, 0.95], offset: [10, 3, 8], fade: 8, vignette: 0.12 },
    overlay: "assinatura",
  },
  {
    id: "polaroid",
    name: "Polaroid",
    recipe: { saturation: 0.92, contrast: 0.96, multiply: [1.05, 1.0, 0.92], offset: [10, 6, 4], fade: 20, grain: 6 },
    overlay: "polaroid",
  },
  {
    id: "monograma",
    name: "Monograma",
    recipe: { saturation: 1.02, contrast: 1.06, multiply: [1.04, 1.0, 0.96], offset: [6, 3, 3], fade: 6, vignette: 0.18 },
    overlay: "monograma",
  },
  // The app's original film preset: warm golden cast, matte shadows, grain and a soft vignette
  {
    id: "analogico",
    name: "Analógico",
    recipe: { multiply: [1.07, 1.02, 0.9], offset: [10, 5, 2], fade: 13, grain: 12, vignette: 0.25 },
  },
  {
    id: "dourado",
    name: "Dourado",
    recipe: { saturation: 1.12, contrast: 1.05, multiply: [1.1, 1.03, 0.86], offset: [12, 6, 0], vignette: 0.18 },
  },
  {
    id: "rose",
    name: "Rosé",
    recipe: { saturation: 0.9, contrast: 0.95, multiply: [1.06, 0.97, 1.0], offset: [14, 4, 10], fade: 18 },
  },
  {
    id: "suave",
    name: "Suave",
    recipe: { saturation: 0.8, contrast: 0.88, brightness: 8, fade: 28 },
  },
  {
    id: "vivido",
    name: "Vívido",
    recipe: { saturation: 1.32, contrast: 1.12, brightness: 2 },
  },
  {
    id: "brisa",
    name: "Brisa",
    recipe: { saturation: 0.95, contrast: 1.03, multiply: [0.94, 1.0, 1.08], offset: [0, 4, 12], fade: 10 },
  },
  {
    id: "sepia",
    name: "Sépia",
    recipe: { mono: true, contrast: 1.02, multiply: [1.07, 0.95, 0.78], offset: [18, 8, 0], fade: 12, grain: 8, vignette: 0.2 },
  },
  {
    id: "pb",
    name: "P&B",
    recipe: { mono: true, contrast: 1.08, brightness: 4 },
  },
  {
    id: "noir",
    name: "Noir",
    recipe: { mono: true, contrast: 1.38, brightness: -6, grain: 10, vignette: 0.42 },
  },
];

export const DEFAULT_PHOTO_FILTER: PhotoFilterId = "analogico";

export function isPhotoFilterId(value: unknown): value is PhotoFilterId {
  return typeof value === "string" && PHOTO_FILTERS.some((f) => f.id === value);
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Applies a Photo Filter in place to the whole canvas. "original" leaves it untouched. */
export function applyPhotoFilter(ctx: CanvasRenderingContext2D, width: number, height: number, filterId: PhotoFilterId): void {
  const recipe = PHOTO_FILTERS.find((f) => f.id === filterId)?.recipe;
  if (!recipe) return;

  const {
    mono = false,
    saturation = 1,
    contrast = 1,
    brightness = 0,
    multiply = [1, 1, 1],
    offset = [0, 0, 0],
    fade = 0,
    grain = 0,
    vignette = 0,
  } = recipe;
  const fadeScale = 1 - fade / 255;

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    if (mono) {
      r = g = b = luma;
    } else if (saturation !== 1) {
      r = luma + (r - luma) * saturation;
      g = luma + (g - luma) * saturation;
      b = luma + (b - luma) * saturation;
    }

    if (contrast !== 1) {
      r = (r - 128) * contrast + 128;
      g = (g - 128) * contrast + 128;
      b = (b - 128) * contrast + 128;
    }

    r = clamp(r + brightness) * multiply[0] + offset[0];
    g = clamp(g + brightness) * multiply[1] + offset[1];
    b = clamp(b + brightness) * multiply[2] + offset[2];

    if (fade) {
      r = fade + clamp(r) * fadeScale;
      g = fade + clamp(g) * fadeScale;
      b = fade + clamp(b) * fadeScale;
    }

    const noise = grain ? (Math.random() - 0.5) * grain : 0;
    data[i] = clamp(r + noise);
    data[i + 1] = clamp(g + noise);
    data[i + 2] = clamp(b + noise);
  }
  ctx.putImageData(imgData, 0, 0);

  if (vignette) {
    const radius = Math.hypot(width / 2, height / 2);
    const gradient = ctx.createRadialGradient(width / 2, height / 2, radius * 0.45, width / 2, height / 2, radius);
    gradient.addColorStop(0, "rgba(0, 0, 0, 0)");
    gradient.addColorStop(0.75, `rgba(30, 20, 10, ${(vignette * 0.28).toFixed(3)})`);
    gradient.addColorStop(1, `rgba(40, 25, 15, ${vignette.toFixed(3)})`);
    ctx.save();
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}
