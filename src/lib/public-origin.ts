/**
 * The origin guests should land on when they scan a QR code, in order:
 * 1. NEXT_PUBLIC_APP_URL, if set (an explicit override, e.g. a custom domain).
 * 2. VERCEL_PROJECT_PRODUCTION_URL, set automatically by Vercel on every
 *    deployment (previews included) to the production domain, without protocol.
 * 3. The origin of the current request (local development).
 */
export function resolvePublicOrigin(requestOrigin: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim().replace(/\/+$/, "");
  if (vercelProd) return vercelProd.startsWith("http") ? vercelProd : `https://${vercelProd}`;
  return requestOrigin;
}

export function originFromHeaders(h: Headers): string {
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto =
    h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return resolvePublicOrigin(`${proto}://${host}`);
}

export function tableGuestUrl(origin: string, eventSlug: string, tableId: string): string {
  return `${origin}/e/${eventSlug}?table=${tableId}`;
}
