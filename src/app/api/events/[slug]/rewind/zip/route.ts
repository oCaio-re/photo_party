import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { ZipArchive } from "archiver";
import { PassThrough, Readable } from "stream";
import { db } from "@/db";
import { events, photos, tables } from "@/db/schema";
import { getStorageProvider } from "@/lib/storage";
import { parseMomentsConfig } from "@/lib/moments";
import { chapterOfMoment } from "@/lib/rewind";
import { MADE_BY_TEXT } from "@/components/MadeByCredit";

export const maxDuration = 300;

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/**
 * Guest download of one Rewind chapter (`?chapter=<moment id>`) as a ZIP of the published
 * files, the versions everyone saw at the party. Stored without compression: photos and
 * videos do not shrink, and skipping zlib keeps large chapters inside the time limit.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const chapter = request.nextUrl.searchParams.get("chapter") || "";
    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });

    const moments = parseMomentsConfig(event.momentsConfig);
    const knownIds = new Set(moments.map((m) => m.id));
    const chapterName = moments.find((m) => m.id === chapter)?.name ?? "Mais momentos";

    const rows = await db
      .select({
        storagePath: photos.storagePath,
        moment: photos.moment,
        guestName: photos.guestName,
        tableIdentifier: tables.identifier,
      })
      .from(photos)
      .leftJoin(tables, eq(photos.tableId, tables.id))
      .where(and(eq(photos.eventId, event.id), eq(photos.status, "approved")))
      .orderBy(asc(photos.createdAt), asc(photos.id));
    const items = rows.filter((r) => chapterOfMoment(r.moment, knownIds) === chapter);
    if (items.length === 0) {
      return NextResponse.json({ error: "Nenhuma foto neste capítulo." }, { status: 404 });
    }

    const storage = getStorageProvider();
    const passThrough = new PassThrough();
    const archive = new ZipArchive({ store: true });
    archive.on("error", (err) => passThrough.destroy(err));
    archive.pipe(passThrough);

    const folder = slugify(`${event.title} ${chapterName}`);
    (async () => {
      try {
        let index = 1;
        for (const item of items) {
          try {
            const stream = await storage.getFileStream(item.storagePath);
            const ext = item.storagePath.split(".").pop() || "jpg";
            const who = slugify([item.guestName, item.tableIdentifier].filter(Boolean).join(" ")) || "convidado";
            const written = new Promise<void>((resolve) => archive.once("entry", () => resolve()));
            archive.append(stream, { name: `${folder}/${String(index).padStart(3, "0")}_${who}.${ext}` });
            await written;
          } catch (fileErr) {
            console.warn(`Rewind zip: could not read ${item.storagePath}`, fileErr);
          }
          index++;
        }
        archive.append(
          [
            `${event.title} · ${chapterName}`,
            "",
            "Fotos e vídeos enviados pelos convidados durante a festa, pelo QR Code de cada mesa.",
            "Obrigado por celebrar com a gente!",
            "",
            MADE_BY_TEXT,
            "",
          ].join("\n"),
          { name: `${folder}/LEIA-ME.txt` }
        );
        await archive.finalize();
      } catch (e) {
        passThrough.destroy(e as Error);
      }
    })();

    return new Response(Readable.toWeb(passThrough) as ReadableStream, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${folder}.zip"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Rewind zip error:", error);
    return NextResponse.json({ error: "Erro ao gerar o arquivo" }, { status: 500 });
  }
}
