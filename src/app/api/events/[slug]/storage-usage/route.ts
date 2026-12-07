import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { events } from "@/db/schema";
import { isHostRequest } from "@/lib/auth";
import { getStorageProvider } from "@/lib/storage";

/** Cloudflare R2's free tier; storage above it costs about US$0.015 per GB-month. */
const FREE_TIER_BYTES = 10 * 1000 ** 3;
const CACHE_MS = 60_000;

let cached: { at: number; bytes: number; objects: number } | null = null;

/** How much of the storage bucket is used, for the Hosts' panel. */
export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });
    if (!isHostRequest(request, event.hostKey)) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    // Listing the bucket takes a request per 1000 files: reuse it for a minute
    if (!cached || Date.now() - cached.at > CACHE_MS) {
      const usage = await getStorageProvider().getUsage();
      cached = { at: Date.now(), ...usage };
    }

    return NextResponse.json({
      usedBytes: cached.bytes,
      objectCount: cached.objects,
      freeTierBytes: FREE_TIER_BYTES,
      measuredAt: cached.at,
    });
  } catch (error) {
    console.error("Storage usage error:", error);
    return NextResponse.json({ error: "Não foi possível medir o armazenamento." }, { status: 500 });
  }
}
