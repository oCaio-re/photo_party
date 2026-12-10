import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { events } from "@/db/schema";
import { isHostRequest } from "@/lib/auth";
import { getGuestPhotoIds } from "@/lib/rewind";

/** The Photos this device uploaded ("Suas fotos" in the Rewind). */
export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });

    const sessionId = request.headers.get("x-guest-session-id")?.trim();
    if (!sessionId) return NextResponse.json({ ids: [] });

    const preview = request.nextUrl.searchParams.get("preview") === "1" && isHostRequest(request, event.hostKey);
    return NextResponse.json({ ids: await getGuestPhotoIds(event.id, sessionId, preview) });
  } catch (error) {
    console.error("Error loading guest photos:", error);
    return NextResponse.json({ ids: [] }, { status: 500 });
  }
}
