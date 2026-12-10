import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { albumRequests, events } from "@/db/schema";
import { isHostRequest } from "@/lib/auth";
import { TOO_MANY_REQUESTS, clientIp, rateLimit } from "@/lib/rate-limit";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Host only: everyone who asked to receive the photos, oldest first. */
export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });
    if (!isHostRequest(request, event.hostKey)) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const rows = await db
      .select({ email: albumRequests.email, guestName: albumRequests.guestName, createdAt: albumRequests.createdAt })
      .from(albumRequests)
      .where(eq(albumRequests.eventId, event.id))
      .orderBy(asc(albumRequests.createdAt));
    return NextResponse.json({ requests: rows });
  } catch (error) {
    console.error("Error listing album requests:", error);
    return NextResponse.json({ error: "Erro ao carregar os e-mails" }, { status: 500 });
  }
}

/** A Guest leaves an email to receive the photos after the party. Re-sending updates the name. */
export async function POST(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) return NextResponse.json({ error: "Evento não encontrado" }, { status: 404 });

    const body = await request.json().catch(() => ({}));
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return NextResponse.json({ error: "Confira o e-mail digitado" }, { status: 400 });
    }
    const guestName =
      typeof body.guestName === "string" && body.guestName.trim() ? body.guestName.trim().slice(0, 80) : null;
    const guestSessionId = request.headers.get("x-guest-session-id")?.trim() || null;

    if (
      !rateLimit(`album:${guestSessionId ?? "none"}`, 10, 10 * 60_000) ||
      !rateLimit(`album-ip:${clientIp(request)}`, 300, 10 * 60_000)
    ) {
      return NextResponse.json({ error: TOO_MANY_REQUESTS }, { status: 429 });
    }

    await db
      .insert(albumRequests)
      .values({ id: crypto.randomUUID(), eventId: event.id, email, guestName, guestSessionId, createdAt: new Date() })
      .onConflictDoUpdate({
        target: [albumRequests.eventId, albumRequests.email],
        // Keep a name given earlier when this submission has none
        set: guestName ? { guestName, guestSessionId } : { guestSessionId },
      });

    return NextResponse.json({ ok: true, email });
  } catch (error) {
    console.error("Error saving album request:", error);
    return NextResponse.json({ error: "Não foi possível salvar. Tente de novo." }, { status: 500 });
  }
}
