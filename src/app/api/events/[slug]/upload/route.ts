import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { events } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getStorageProvider } from "@/lib/storage";
import { MAX_PHOTO_BYTES, fileTooLargeError, maxUploadBytes, validateMediaBuffer } from "@/lib/file-security";
import {
  DIRECT_UPLOAD_KEY,
  claimOriginal,
  claimPendingUpload,
  createPhotoRecord,
  getUploadBlockReason,
  inspectStoredFile,
  releasePendingUpload,
} from "@/lib/uploads";
import crypto from "crypto";

const INVALID_MEDIA_ERROR =
  "Arquivo inválido. Por favor envie uma foto (JPEG, PNG, WebP) ou clipe de vídeo (MP4, WebM, MOV).";

/**
 * Publishes a Photo or Video Clip. Two modes:
 * - JSON `{ key, ...metadata }`: step 2 of the direct upload flow. The browser already
 *   PUT the file to object storage using a presigned URL; here we verify it and record it.
 * - multipart/form-data with `file`: server-side upload (local development fallback).
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;

    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) {
      return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });
    }

    const blockReason = getUploadBlockReason(event);
    if (blockReason) {
      return NextResponse.json({ error: blockReason }, { status: 403 });
    }

    const headerSessionId = request.headers.get("x-guest-session-id");
    const storage = getStorageProvider();

    if (request.headers.get("content-type")?.includes("application/json")) {
      const body = await request.json().catch(() => ({}));
      const key = typeof body.key === "string" ? body.key : "";
      if (!DIRECT_UPLOAD_KEY.test(key)) {
        return NextResponse.json({ error: "Envio inválido." }, { status: 400 });
      }

      // Claim the key atomically: only keys issued for this Event, and only once
      const claimed = await claimPendingUpload(event.id, key);
      if (!claimed) {
        return NextResponse.json({ error: "Envio expirado ou já publicado. Tente novamente." }, { status: 409 });
      }

      let originalKey: string | null = null;
      try {
        // The Photo and its unfiltered original are verified side by side
        const [file, original] = await Promise.all([
          inspectStoredFile(storage, key),
          body.originalKey ? claimOriginal(storage, event.id, body.originalKey) : Promise.resolve(null),
        ]);
        originalKey = original;

        if (!file) {
          // Nothing was uploaded; put the claims back so the Guest can retry the PUT
          await releasePendingUpload(event.id, key);
          if (originalKey) await releasePendingUpload(event.id, originalKey);
          return NextResponse.json({ error: "Arquivo não encontrado. Tente enviar novamente." }, { status: 400 });
        }

        const tooLarge = file.size > maxUploadBytes(file.mediaType);
        if (tooLarge || !file.valid) {
          await storage.deleteFile(key);
          if (originalKey) await releasePendingUpload(event.id, originalKey);
          return NextResponse.json(
            { error: tooLarge ? fileTooLargeError(file.mediaType) : INVALID_MEDIA_ERROR },
            { status: 400 }
          );
        }

        if (file.mediaType !== "photo" && originalKey) {
          // Only Photos have an unfiltered original
          await releasePendingUpload(event.id, originalKey);
          originalKey = null;
        }

        const result = await createPhotoRecord({
          event,
          storagePath: key,
          url: storage.getPublicUrl(key),
          originalStoragePath: originalKey,
          mediaType: file.mediaType,
          metadata: { ...body, guestSessionId: body.guestSessionId || headerSessionId },
        });
        return NextResponse.json(result);
      } catch (error) {
        // Restore the claims so the cleanup cron still owns the files if nothing was published
        await releasePendingUpload(event.id, key);
        if (originalKey) await releasePendingUpload(event.id, originalKey);
        throw error;
      }
    }

    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "Nenhum arquivo enviado" }, { status: 400 });
    }

    // Multipart fallback: Vercel caps the body near 4.5MB anyway
    if (file.size > MAX_PHOTO_BYTES) {
      return NextResponse.json({ error: fileTooLargeError(file.type.startsWith("video/") ? "video" : "photo") }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Validate magic bytes & extension (image or video clip)
    const { valid, mediaType, extension, mime } = validateMediaBuffer(buffer);
    if (!valid) {
      return NextResponse.json({ error: INVALID_MEDIA_ERROR }, { status: 400 });
    }

    const uniqueFilename = `${crypto.randomUUID()}.${extension}`;
    const { storagePath, url } = await storage.uploadFile(buffer, uniqueFilename, mime);

    // Unfiltered original of a filtered Photo (best effort, like the direct flow)
    let originalStoragePath: string | null = null;
    const original = formData.get("original");
    if (mediaType === "photo" && original instanceof File && original.size <= MAX_PHOTO_BYTES) {
      const originalBuffer = Buffer.from(await original.arrayBuffer());
      const check = validateMediaBuffer(originalBuffer);
      if (check.valid && check.mediaType === "photo") {
        const stored = await storage.uploadFile(originalBuffer, `${crypto.randomUUID()}.${check.extension}`, check.mime);
        originalStoragePath = stored.storagePath;
      }
    }

    const field = (name: string) => formData.get(name) as string | null;
    const result = await createPhotoRecord({
      event,
      storagePath,
      url,
      originalStoragePath,
      mediaType,
      metadata: {
        tableId: field("tableId"),
        questId: field("questId"),
        guestName: field("guestName"),
        message: field("message"),
        moment: field("moment"),
        filter: field("filter"),
        guestSessionId: field("guestSessionId") || headerSessionId,
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json({ error: "Falha ao processar o upload da foto." }, { status: 500 });
  }
}
