import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import crypto from "crypto";

/**
 * Host authentication. Secrets live only in environment variables (the repository is
 * public): ADMIN_PASSWORD for the Hosts' login and ADMIN_SESSION_SECRET (32+ chars) to sign
 * session cookies. Without them in production the admin login stays closed.
 */

export const ADMIN_COOKIE_NAME = "photo_party_admin_session";
const SESSION_MAX_AGE = 30 * 24 * 60 * 60; // 30 days in seconds

/** Who may sign in to the admin panel (not a secret; the password is) */
const ADMIN_USERNAMES = ["caio", "sarah"];

const DEV_SESSION_SECRET = "dev-only-session-secret-never-used-in-production";

function sessionSecret(): string {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (process.env.NODE_ENV !== "production") return DEV_SESSION_SECRET;
  throw new Error("ADMIN_SESSION_SECRET is missing or shorter than 32 characters");
}

/** Constant-time string comparison (hashing first makes lengths equal). */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** True when the admin login can work: password and session secret are configured. */
export function isAdminLoginConfigured(): boolean {
  try {
    sessionSecret();
    return Boolean(process.env.ADMIN_PASSWORD);
  } catch {
    return false;
  }
}

/** The normalized username when the credentials are right, else null. */
export function verifyAdminCredentials(username: string, password: string): string | null {
  const expected = process.env.ADMIN_PASSWORD;
  const user = username.toLowerCase().trim();
  // Always compare, so a wrong username takes as long as a wrong password
  const passwordOk = Boolean(expected) && safeEqual(password, expected || "");
  return passwordOk && ADMIN_USERNAMES.includes(user) ? user : null;
}

export interface AdminSession {
  username: string;
  role: "host";
  createdAt: number;
}

/**
 * Creates an HMAC-signed session string
 */
export function createSessionToken(username: string): string {
  const payload = JSON.stringify({
    username: username.charAt(0).toUpperCase() + username.slice(1).toLowerCase(),
    role: "host",
    createdAt: Date.now(),
  });
  const encodedPayload = Buffer.from(payload).toString("base64url");
  const signature = crypto.createHmac("sha256", sessionSecret()).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

/**
 * Validates and decodes session token
 */
export function verifySessionToken(token: string): AdminSession | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [encodedPayload, signature] = parts;

    const expectedSignature = crypto.createHmac("sha256", sessionSecret()).update(encodedPayload).digest("base64url");
    if (!safeEqual(signature, expectedSignature)) {
      return null;
    }

    const payloadText = Buffer.from(encodedPayload, "base64url").toString("utf-8");
    const session: AdminSession = JSON.parse(payloadText);

    // Verify session age (max 30 days)
    if (Date.now() - session.createdAt > SESSION_MAX_AGE * 1000) {
      return null;
    }

    return session;
  } catch {
    return null;
  }
}

/**
 * Server-side helper to read the current authenticated admin session
 */
export async function getAdminSession(): Promise<AdminSession | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
    if (!token) return null;
    return verifySessionToken(token);
  } catch {
    return null;
  }
}

/**
 * Whether an API request comes from a Host of this Event: a signed admin session cookie,
 * or the Event's host key as `Authorization: Bearer <key>` or `?key=<key>`.
 */
export function isHostRequest(request: NextRequest, hostKey: string): boolean {
  const token = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  if (token && verifySessionToken(token)) return true;

  const authHeader = request.headers.get("authorization");
  const keyParam = new URL(request.url).searchParams.get("key");
  const providedKey = authHeader?.replace(/^Bearer\s+/i, "") || keyParam;
  return Boolean(providedKey && hostKey && safeEqual(providedKey, hostKey));
}
