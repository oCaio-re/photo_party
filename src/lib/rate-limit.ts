import type { NextRequest } from "next/server";

/**
 * Best-effort, in-memory rate limiting (sliding window). Each serverless instance keeps its
 * own counters, so limits are approximate; they stop brute force and accidental floods
 * from one client without needing an external store.
 */

const hits = new Map<string, number[]>();
const MAX_KEYS = 10_000;

/** Records a hit for `key`; false when it already made `limit` hits in the last `windowMs`. */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);

  // Keep memory bounded: drop the oldest keys (Map keeps insertion order)
  if (hits.size > MAX_KEYS) {
    for (const oldKey of hits.keys()) {
      hits.delete(oldKey);
      if (hits.size <= MAX_KEYS * 0.9) break;
    }
  }
  return true;
}

/** The caller's IP as Vercel reports it. Guests on the venue Wi-Fi may share one. */
export function clientIp(request: NextRequest): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

export const TOO_MANY_REQUESTS = "Muitas tentativas em pouco tempo. Espere um pouco e tente de novo.";
