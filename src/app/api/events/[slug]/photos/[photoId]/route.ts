import { NextRequest, NextResponse } from "next/server";
import { isHostRequest } from "@/lib/auth";
import { db } from "@/db";
import { events, photos } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { getStorageProvider } from "@/lib/storage";


export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ slug: string; photoId: string }> }
) {
  try {
    const { slug, photoId } = await context.params;

    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) {
      return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });
    }

    if (!isHostRequest(request, event.hostKey)) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const { status, isFavorite } = body;
    const changes: { status?: "approved" | "hidden" | "pending"; isFavorite?: boolean } = {};

    if (status !== undefined) {
      if (!["approved", "hidden", "pending"].includes(status)) {
        return NextResponse.json({ error: "Estado inválido" }, { status: 400 });
      }
      changes.status = status;
    }
    // The Hosts' picks for the Rewind
    if (isFavorite !== undefined) {
      if (typeof isFavorite !== "boolean") {
        return NextResponse.json({ error: "Favorito inválido" }, { status: 400 });
      }
      changes.isFavorite = isFavorite;
    }
    if (Object.keys(changes).length === 0) {
      return NextResponse.json({ error: "Nada para atualizar" }, { status: 400 });
    }

    await db
      .update(photos)
      .set(changes)
      .where(and(eq(photos.id, photoId), eq(photos.eventId, event.id)));

    return NextResponse.json({ success: true, photoId, ...changes });
  } catch (error) {
    console.error("Error updating photo status:", error);
    return NextResponse.json({ error: "Erro ao atualizar estado da foto" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ slug: string; photoId: string }> }
) {
  try {
    const { slug, photoId } = await context.params;

    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) {
      return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });
    }

    const [photo] = await db
      .select()
      .from(photos)
      .where(and(eq(photos.id, photoId), eq(photos.eventId, event.id)))
      .limit(1);

    if (!photo) {
      return NextResponse.json({ error: "Foto não encontrada" }, { status: 404 });
    }

    const isHost = isHostRequest(request, event.hostKey);
    const url = new URL(request.url);
    const guestSessionId = (
      request.headers.get("x-guest-session-id") ||
      url.searchParams.get("guestSessionId") ||
      ""
    ).trim();

    const isAuthor = Boolean(
      guestSessionId &&
      photo.guestSessionId &&
      photo.guestSessionId === guestSessionId
    );

    if (!isHost && !isAuthor) {
      return NextResponse.json(
        { error: "Você só tem permissão para apagar fotos enviadas por você." },
        { status: 403 }
      );
    }

    // A single statement is atomic; likes and comments go with it via ON DELETE CASCADE
    await db.delete(photos).where(eq(photos.id, photoId));

    // Remove the file only after the row is gone, so a failure never leaves a broken Photo
    try {
      const storage = getStorageProvider();
      await storage.deleteFile(photo.storagePath);
      if (photo.originalStoragePath) await storage.deleteFile(photo.originalStoragePath);
    } catch (e) {
      console.warn("Storage deletion warning:", e);
    }

    return NextResponse.json({ success: true, photoId });
  } catch (error) {
    console.error("Error deleting photo:", error);
    return NextResponse.json({ error: "Erro ao excluir foto" }, { status: 500 });
  }
}
