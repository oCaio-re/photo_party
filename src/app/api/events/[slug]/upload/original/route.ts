import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { events, photos } from "@/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { getStorageProvider } from "@/lib/storage";
import { claimOriginal } from "@/lib/uploads";

/**
 * Attaches the unfiltered original of a filtered Photo that finished uploading after the
 * Photo was published (the Guest doesn't wait for it). Only the Photo's author can attach,
 * and only once. Body: `{ photoId, key }`, with the author's `x-guest-session-id` header.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const guestSessionId = request.headers.get("x-guest-session-id")?.trim();
    const body = await request.json().catch(() => ({}));
    const photoId = typeof body.photoId === "string" ? body.photoId : "";
    if (!guestSessionId || !photoId) {
      return NextResponse.json({ error: "Envio inválido." }, { status: 400 });
    }

    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) {
      return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });
    }

    const [photo] = await db
      .select({ id: photos.id })
      .from(photos)
      .where(
        and(
          eq(photos.id, photoId),
          eq(photos.eventId, event.id),
          eq(photos.guestSessionId, guestSessionId),
          eq(photos.mediaType, "photo"),
          isNull(photos.originalStoragePath)
        )
      )
      .limit(1);
    if (!photo) {
      // Deleted meanwhile, not this Guest's, or already has one: the file stays pending for the cron
      return NextResponse.json({ error: "Foto não encontrada" }, { status: 404 });
    }

    const storage = getStorageProvider();
    const originalKey = await claimOriginal(storage, event.id, body.key);
    if (!originalKey) {
      return NextResponse.json({ error: "Arquivo original inválido." }, { status: 400 });
    }

    await db.update(photos).set({ originalStoragePath: originalKey }).where(eq(photos.id, photo.id));
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Attach original error:", error);
    return NextResponse.json({ error: "Falha ao guardar a foto original." }, { status: 500 });
  }
}
