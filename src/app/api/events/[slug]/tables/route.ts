import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { events, tables } from "@/db/schema";
import { eq, inArray } from "drizzle-orm";
import { generateQrCodeDataUrl } from "@/lib/qrcode";
import crypto from "crypto";
import { resolvePublicOrigin, tableGuestUrl } from "@/lib/public-origin";

function verifyHostKey(request: NextRequest, hostKey: string): boolean {
  const authHeader = request.headers.get("authorization");
  const url = new URL(request.url);
  const keyParam = url.searchParams.get("key");
  const providedKey = authHeader?.replace(/^Bearer\s+/i, "") || keyParam;
  return Boolean(providedKey && providedKey === hostKey);
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;

    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) {
      return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });
    }

    const hostOrigin = resolvePublicOrigin(request.nextUrl.origin);
    const allTables = await db.select().from(tables).where(eq(tables.eventId, event.id));

    // Ensure all tables have QR codes generated
    const tablesWithQr = await Promise.all(
      allTables.map(async (t) => {
        const guestUrl = `${hostOrigin}/e/${event.slug}?table=${t.id}`;
        const qrCode = await generateQrCodeDataUrl(guestUrl);
        return {
          ...t,
          qrCodeDataUrl: qrCode,
          guestUrl,
        };
      })
    );

    return NextResponse.json({
      tables: tablesWithQr,
      genericQr: await generateQrCodeDataUrl(`${hostOrigin}/e/${event.slug}`),
      genericUrl: `${hostOrigin}/e/${event.slug}`,
    });
  } catch (error) {
    console.error("Error fetching tables:", error);
    return NextResponse.json({ error: "Erro ao carregar mesas" }, { status: 500 });
  }
}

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

    if (!verifyHostKey(request, event.hostKey)) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const body = await request.json();
    const { count, names, prefix = "Mesa" } = body;
    const now = new Date();
    const origin = resolvePublicOrigin(request.nextUrl.origin);

    const created = [];

    if (Array.isArray(names) && names.length > 0) {
      for (const name of names) {
        if (typeof name === "string" && name.trim()) {
          const id = crypto.randomUUID();
          const guestUrl = `${origin}/e/${event.slug}?table=${id}`;
          const qrCodeDataUrl = await generateQrCodeDataUrl(guestUrl);

          await db.insert(tables).values({
            id,
            eventId: event.id,
            identifier: name.trim(),
            qrCodeDataUrl,
            createdAt: now,
          });

          created.push({ id, identifier: name.trim(), qrCodeDataUrl, guestUrl });
        }
      }
    } else if (Number(count) > 0) {
      const tableCount = Math.min(Number(count), 100);
      for (let i = 1; i <= tableCount; i++) {
        const id = crypto.randomUUID();
        const identifier = `${prefix} ${i}`;
        const guestUrl = `${origin}/e/${event.slug}?table=${id}`;
        const qrCodeDataUrl = await generateQrCodeDataUrl(guestUrl);

        await db.insert(tables).values({
          id,
          eventId: event.id,
          identifier,
          qrCodeDataUrl,
          createdAt: now,
        });

        created.push({ id, identifier, qrCodeDataUrl, guestUrl });
      }
    } else {
      return NextResponse.json({ error: "Especifique uma quantidade de mesas ou lista de nomes" }, { status: 400 });
    }

    return NextResponse.json({ success: true, created });
  } catch (error) {
    console.error("Error creating tables:", error);
    return NextResponse.json({ error: "Erro ao gerar mesas" }, { status: 500 });
  }
}

const naturalCompare = (a: string, b: string) =>
  a.localeCompare(b, "pt", { numeric: true, sensitivity: "base" });

/**
 * Set the absolute number of tables for the event.
 * Grows by appending "Mesa N" (continuing after the highest existing number),
 * or shrinks by removing the most recently created tables.
 * Photos linked to removed tables keep existing (their table link is cleared).
 */
export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;

    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) {
      return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });
    }

    if (!verifyHostKey(request, event.hostKey)) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const body = await request.json();
    const total = Number(body?.total);
    const prefix = typeof body?.prefix === "string" && body.prefix.trim() ? body.prefix.trim() : "Mesa";

    if (!Number.isInteger(total) || total < 0 || total > 100) {
      return NextResponse.json({ error: "Número de mesas deve estar entre 0 e 100" }, { status: 400 });
    }

    const origin = resolvePublicOrigin(request.nextUrl.origin);
    const existing = (await db.select().from(tables).where(eq(tables.eventId, event.id))).sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || naturalCompare(a.identifier, b.identifier)
    );

    if (total < existing.length) {
      const toRemove = existing.slice(total).map((t) => t.id);
      await db.delete(tables).where(inArray(tables.id, toRemove));
    } else if (total > existing.length) {
      const numberPattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+(\\d+)$`, "i");
      let next =
        existing.reduce((max, t) => {
          const m = t.identifier.match(numberPattern);
          return m ? Math.max(max, Number(m[1])) : max;
        }, 0) + 1;

      const now = new Date();
      const rows = [];
      for (let i = existing.length; i < total; i++) {
        const id = crypto.randomUUID();
        const guestUrl = `${origin}/e/${event.slug}?table=${id}`;
        rows.push({
          id,
          eventId: event.id,
          identifier: `${prefix} ${next++}`,
          qrCodeDataUrl: await generateQrCodeDataUrl(guestUrl),
          createdAt: now,
        });
      }
      await db.insert(tables).values(rows);
    }

    const finalTables = (await db.select().from(tables).where(eq(tables.eventId, event.id)))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || naturalCompare(a.identifier, b.identifier));
    const finalWithQr = await Promise.all(
      finalTables.map(async (t) => {
        const guestUrl = tableGuestUrl(origin, event.slug, t.id);
        return {
          id: t.id,
          identifier: t.identifier,
          guestUrl,
          qrCodeDataUrl: await generateQrCodeDataUrl(guestUrl),
        };
      })
    );

    return NextResponse.json({ success: true, tables: finalWithQr });
  } catch (error) {
    console.error("Error setting table count:", error);
    return NextResponse.json({ error: "Erro ao atualizar mesas" }, { status: 500 });
  }
}
