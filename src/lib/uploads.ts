import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { pendingUploads, photos, tables, photoQuests, type Event } from "@/db/schema";
import { getStorageProvider } from "@/lib/storage";
import { MAX_UPLOAD_BYTES, validateMediaBuffer } from "@/lib/file-security";
import { isPhotoFilterId } from "@/lib/photo-filters";

/** Returns a guest-facing reason when the Event is not accepting uploads. */
export function getUploadBlockReason(event: Event): string | null {
  if (event.isUploadClosed) {
    return "O recebimento de fotos deste evento foi encerrado pelo anfitrião.";
  }
  if (event.uploadDeadline && new Date() > event.uploadDeadline) {
    return "A janela de tempo para envio de fotos expirou.";
  }
  return null;
}

// Keys are issued by /upload/presign as `<uuid>.<ext>`
export const DIRECT_UPLOAD_KEY =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic|mp4|webm|mov)$/;

type Storage = ReturnType<typeof getStorageProvider>;

/** Size and media type of a file a browser PUT to storage; null when nothing is there. */
export async function inspectStoredFile(storage: Storage, key: string) {
  // Size and magic bytes are fetched side by side: one round trip of latency instead of two
  const [size, head] = await Promise.all([
    storage.getFileSize(key),
    storage.readFileHead(key, 32).catch(() => null),
  ]);
  if (size === null || head === null) return null;
  return { size, ...validateMediaBuffer(head) };
}

/** Takes a presigned key out of pending_uploads, binding it to this Event. Null if not ours or already used. */
export async function claimPendingUpload(eventId: string, key: string) {
  const [claimed] = await db
    .delete(pendingUploads)
    .where(and(eq(pendingUploads.key, key), eq(pendingUploads.eventId, eventId)))
    .returning();
  return claimed ?? null;
}

/** Puts a key back in pending_uploads so the cleanup cron still owns its file. */
export async function releasePendingUpload(eventId: string, key: string) {
  await db.insert(pendingUploads).values({ key, eventId, createdAt: new Date() }).onConflictDoNothing().catch(() => {});
}

/**
 * Claims the unfiltered original a Guest uploaded next to a filtered Photo. Best effort:
 * anything wrong with it only drops the original, never the Photo. Returns its key, or null.
 */
export async function claimOriginal(storage: Storage, eventId: string, key: unknown): Promise<string | null> {
  if (typeof key !== "string" || !DIRECT_UPLOAD_KEY.test(key)) return null;
  if (!(await claimPendingUpload(eventId, key))) return null;
  try {
    const file = await inspectStoredFile(storage, key);
    if (!file) return null;
    if (file.size > MAX_UPLOAD_BYTES || !file.valid || file.mediaType !== "photo") {
      await storage.deleteFile(key);
      return null;
    }
    return key;
  } catch (error) {
    console.warn("Could not verify the unfiltered original:", error);
    await releasePendingUpload(eventId, key);
    return null;
  }
}

export interface UploadMetadata {
  tableId?: string | null;
  questId?: string | null;
  guestName?: string | null;
  message?: string | null;
  moment?: string | null;
  guestSessionId?: string | null;
  filter?: string | null;
}

function cleanString(value: unknown, maxLength: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, maxLength) : null;
}

/**
 * Validates table/quest ownership, inserts the Photo row and builds the API response
 * shared by both the server-side and direct-to-storage upload flows.
 */
export async function createPhotoRecord(params: {
  event: Event;
  storagePath: string;
  url: string;
  /** Unfiltered copy of a filtered Photo, for the Host's download */
  originalStoragePath?: string | null;
  mediaType: "photo" | "video";
  metadata: UploadMetadata;
}) {
  const { event, storagePath, url, originalStoragePath = null, mediaType, metadata } = params;

  const tableId = cleanString(metadata.tableId, 100);
  const questId = cleanString(metadata.questId, 100);
  // Independent lookups, run side by side
  const [[tableRecord], [questRecord]] = await Promise.all([
    tableId ? db.select().from(tables).where(eq(tables.id, tableId)).limit(1) : Promise.resolve([]),
    questId ? db.select().from(photoQuests).where(eq(photoQuests.id, questId)).limit(1) : Promise.resolve([]),
  ]);
  const validTableId = tableRecord && tableRecord.eventId === event.id ? tableRecord.id : null;
  const questMatches = Boolean(questRecord && questRecord.eventId === event.id);
  const validQuestId: string | null = questMatches ? questRecord!.id : null;
  const validQuestTitle: string | null = questMatches ? questRecord!.title : null;

  const guestName = cleanString(metadata.guestName, 100);
  const message = cleanString(metadata.message, 500);
  const moment = cleanString(metadata.moment, 50);
  const guestSessionId = cleanString(metadata.guestSessionId, 100);
  const filter = mediaType === "photo" && isPhotoFilterId(metadata.filter) ? metadata.filter : null;

  const initialStatus = event.moderationPolicy === "approval_required" ? "pending" : "approved";
  const photoId = crypto.randomUUID();
  const now = new Date();

  await db.insert(photos).values({
    id: photoId,
    eventId: event.id,
    tableId: validTableId,
    questId: validQuestId,
    questTitle: validQuestTitle,
    guestName,
    guestSessionId,
    message,
    mediaType,
    moment,
    storagePath,
    url,
    originalStoragePath,
    filter,
    status: initialStatus,
    createdAt: now,
  });

  return {
    success: true,
    photo: {
      id: photoId,
      url,
      status: initialStatus,
      guestName,
      message,
      mediaType,
      moment,
      questId: validQuestId,
      questTitle: validQuestTitle,
      canDelete: true,
      createdAt: now.toISOString(),
    },
    message:
      initialStatus === "pending"
        ? "Mídia enviada com sucesso! Aguardando aprovação do anfitrião."
        : "Mídia publicada com sucesso na Live Gallery!",
  };
}
