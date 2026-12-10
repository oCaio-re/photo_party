import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMessages, photoQuests, photos, tables, type Event } from "@/db/schema";
import { mediaUrl } from "@/lib/media-url";
import { parseMomentsConfig } from "@/lib/moments";

/**
 * Data for the post-party Rewind: every published Photo in party order, grouped into
 * chapters (one per Wedding Moment) with a short highlight reel each, plus the night's
 * numbers and highlights. Built on the server so nothing private (session ids) leaves it.
 */

export interface RewindPhoto {
  id: string;
  url: string;
  mediaType: "photo" | "video";
  guestName: string | null;
  message: string | null;
  tableIdentifier: string | null;
  questTitle: string | null;
  moment: string | null;
  likeCount: number;
  commentCount: number;
  isFavorite: boolean;
  createdAt: number;
}

export interface RewindChapter {
  id: string;
  name: string;
  icon: string;
  description: string | null;
  coverId: string;
  /** Every Photo of the chapter, in party order. */
  photoIds: string[];
  /** The Stories reel: Hosts' favorites first, then the most liked, shown in party order. */
  highlightIds: string[];
}

export interface RewindData {
  photos: RewindPhoto[];
  chapters: RewindChapter[];
  stats: { photos: number; videos: number; likes: number; comments: number; guests: number; tables: number };
  topLikedIds: string[];
  quests: { title: string; icon: string; photoId: string; count: number }[];
  topTable: { identifier: string; count: number } | null;
  messages: { id: string; guestName: string; message: string; tableIdentifier: string | null }[];
}

const HIGHLIGHTS_PER_CHAPTER = 15;
const OTHER_CHAPTER_ID = "outros";

/** Photos without a Wedding Moment end up in a closing "Mais momentos" chapter. */
export function chapterOfMoment(moment: string | null, knownIds: Set<string>): string {
  return moment && knownIds.has(moment) ? moment : OTHER_CHAPTER_ID;
}

function pickHighlights(chapterPhotos: RewindPhoto[]): string[] {
  if (chapterPhotos.length <= HIGHLIGHTS_PER_CHAPTER) return chapterPhotos.map((p) => p.id);
  const ranked = [...chapterPhotos].sort(
    (a, b) =>
      Number(b.isFavorite) - Number(a.isFavorite) ||
      Number(Boolean(b.message)) - Number(Boolean(a.message)) ||
      b.likeCount - a.likeCount ||
      a.createdAt - b.createdAt
  );
  const chosen = new Set(ranked.slice(0, HIGHLIGHTS_PER_CHAPTER).map((p) => p.id));
  return chapterPhotos.filter((p) => chosen.has(p.id)).map((p) => p.id);
}

/** `includeHidden` is the Hosts' preview: hidden and pending Photos count too. */
export async function getRewindData(event: Event, options: { includeHidden?: boolean } = {}): Promise<RewindData> {
  const statusFilter = options.includeHidden ? undefined : eq(photos.status, "approved");

  const rows = await db
    .select({
      id: photos.id,
      url: photos.url,
      mediaType: photos.mediaType,
      guestName: photos.guestName,
      message: photos.message,
      tableIdentifier: tables.identifier,
      questTitle: photos.questTitle,
      moment: photos.moment,
      isFavorite: photos.isFavorite,
      createdAt: photos.createdAt,
      guestSessionId: photos.guestSessionId,
      likeCount: sql<number>`(SELECT COUNT(*) FROM photo_likes WHERE photo_likes.photo_id = ${photos.id})`.mapWith(Number),
      commentCount: sql<number>`(SELECT COUNT(*) FROM photo_comments WHERE photo_comments.photo_id = ${photos.id})`.mapWith(Number),
    })
    .from(photos)
    .leftJoin(tables, eq(photos.tableId, tables.id))
    .where(statusFilter ? and(eq(photos.eventId, event.id), statusFilter) : eq(photos.eventId, event.id))
    .orderBy(asc(photos.createdAt), asc(photos.id));

  const allPhotos: RewindPhoto[] = rows.map((r) => ({
    id: r.id,
    url: mediaUrl(r.url),
    mediaType: r.mediaType === "video" ? "video" : "photo",
    guestName: r.guestName,
    message: r.message,
    tableIdentifier: r.tableIdentifier,
    questTitle: r.questTitle,
    moment: r.moment,
    likeCount: r.likeCount || 0,
    commentCount: r.commentCount || 0,
    isFavorite: r.isFavorite,
    createdAt: r.createdAt.getTime(),
  }));

  // Chapters follow the Event's Wedding Moments in their configured order
  const moments = parseMomentsConfig(event.momentsConfig);
  const knownIds = new Set(moments.map((m) => m.id));
  const byChapter = new Map<string, RewindPhoto[]>();
  for (const p of allPhotos) {
    const id = chapterOfMoment(p.moment, knownIds);
    byChapter.set(id, [...(byChapter.get(id) ?? []), p]);
  }
  const chapterDefs = [
    ...moments.map((m) => ({ id: m.id, name: m.name, icon: m.icon, description: m.description ?? null })),
    { id: OTHER_CHAPTER_ID, name: "Mais momentos", icon: "📸", description: "Outros cliques da noite" },
  ];
  const chapters: RewindChapter[] = chapterDefs
    .filter((c) => (byChapter.get(c.id)?.length ?? 0) > 0)
    .map((c) => {
      const list = byChapter.get(c.id)!;
      const stills = list.filter((p) => p.mediaType === "photo");
      const coverPool = stills.length > 0 ? stills : list;
      const cover =
        coverPool.find((p) => p.isFavorite) ?? [...coverPool].sort((a, b) => b.likeCount - a.likeCount)[0];
      return { ...c, coverId: cover.id, photoIds: list.map((p) => p.id), highlightIds: pickHighlights(list) };
    });

  const topLikedIds = [...allPhotos]
    .filter((p) => p.likeCount > 0)
    .sort((a, b) => b.likeCount - a.likeCount || a.createdAt - b.createdAt)
    .slice(0, 10)
    .map((p) => p.id);

  // One Photo per fulfilled Photo Quest: the most liked
  const questIcons = new Map(
    (await db.select({ title: photoQuests.title, icon: photoQuests.icon }).from(photoQuests).where(eq(photoQuests.eventId, event.id))).map(
      (q) => [q.title, q.icon || "🎯"]
    )
  );
  const byQuest = new Map<string, RewindPhoto[]>();
  for (const p of allPhotos) {
    if (p.questTitle) byQuest.set(p.questTitle, [...(byQuest.get(p.questTitle) ?? []), p]);
  }
  const quests = [...byQuest.entries()].map(([title, list]) => ({
    title,
    icon: questIcons.get(title) ?? "🎯",
    photoId: [...list].sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || b.likeCount - a.likeCount)[0].id,
    count: list.length,
  }));

  const tableCounts = new Map<string, number>();
  for (const p of allPhotos) {
    if (p.tableIdentifier) tableCounts.set(p.tableIdentifier, (tableCounts.get(p.tableIdentifier) ?? 0) + 1);
  }
  const [topTableEntry] = [...tableCounts.entries()].sort((a, b) => b[1] - a[1]);

  const messageRows = await db
    .select({
      id: chatMessages.id,
      guestName: chatMessages.guestName,
      message: chatMessages.message,
      tableIdentifier: chatMessages.tableIdentifier,
    })
    .from(chatMessages)
    .where(eq(chatMessages.eventId, event.id))
    .orderBy(desc(chatMessages.createdAt))
    .limit(80);

  const guests = new Set(rows.map((r) => r.guestSessionId).filter(Boolean));

  return {
    photos: allPhotos,
    chapters,
    stats: {
      photos: allPhotos.filter((p) => p.mediaType === "photo").length,
      videos: allPhotos.filter((p) => p.mediaType === "video").length,
      likes: allPhotos.reduce((sum, p) => sum + p.likeCount, 0),
      comments: allPhotos.reduce((sum, p) => sum + p.commentCount, 0),
      guests: guests.size,
      tables: tableCounts.size,
    },
    topLikedIds,
    quests,
    topTable: topTableEntry ? { identifier: topTableEntry[0], count: topTableEntry[1] } : null,
    messages: messageRows.reverse(),
  };
}

/** Ids of the Photos a Guest's device uploaded (for "Suas fotos"); session ids never leave the server. */
export async function getGuestPhotoIds(eventId: string, guestSessionId: string, includeHidden = false): Promise<string[]> {
  const rows = await db
    .select({ id: photos.id })
    .from(photos)
    .where(
      and(
        eq(photos.eventId, eventId),
        eq(photos.guestSessionId, guestSessionId),
        includeHidden ? inArray(photos.status, ["approved", "hidden", "pending"]) : eq(photos.status, "approved")
      )
    );
  return rows.map((r) => r.id);
}
