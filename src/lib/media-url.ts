/**
 * Media is served from our own domain under /fotos/<key>: next.config rewrites that path
 * to the R2 public bucket and vercel.json makes Vercel's CDN cache the responses, so a
 * crowd opening the gallery at once hits Vercel's cache instead of r2.dev's rate limit.
 */
export const MEDIA_PATH_PREFIX = "/fotos";

/**
 * The URL to hand to browsers for a stored media URL. Rows saved before the switch hold
 * the bucket's r2.dev address; they are rewritten here, so the database needs no migration.
 */
export function mediaUrl(storedUrl: string): string {
  const base = process.env.R2_PUBLIC_URL?.replace(/\/$/, "");
  if (base && storedUrl.startsWith(`${base}/`)) {
    return `${MEDIA_PATH_PREFIX}/${storedUrl.slice(base.length + 1)}`;
  }
  return storedUrl;
}
