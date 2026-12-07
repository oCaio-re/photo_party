import { NextRequest, NextResponse } from "next/server";
import { TOO_MANY_REQUESTS, clientIp, rateLimit } from "@/lib/rate-limit";
import { db } from "@/db";
import { events, chatMessages } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import crypto from "crypto";

type ChatRow = typeof chatMessages.$inferSelect;

/**
 * What Guests may see of a message: never the author's session id, which also
 * authorizes deleting their content. `isMine` tells the viewer which ones are theirs.
 */
function publicMessage(row: ChatRow, viewerSessionId: string | null) {
  return {
    id: row.id,
    guestName: row.guestName,
    tableIdentifier: row.tableIdentifier,
    message: row.message,
    createdAt: row.createdAt,
    isMine: Boolean(viewerSessionId && row.guestSessionId === viewerSessionId),
  };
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

    // Take the 150 newest messages, then return them in chronological order
    const latestFirst = await db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.eventId, event.id))
      .orderBy(desc(chatMessages.createdAt))
      .limit(150);
    const viewer = request.headers.get("x-guest-session-id")?.trim() || null;
    const messages = latestFirst.reverse().map((row) => publicMessage(row, viewer));

    return NextResponse.json({ messages });
  } catch (error) {
    console.error("Error fetching chat messages:", error);
    return NextResponse.json({ error: "Erro ao carregar mensagens" }, { status: 500 });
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

    const body = await request.json().catch(() => ({}));
    const rawMessage = typeof body.message === "string" ? body.message.trim() : "";

    if (!rawMessage) {
      return NextResponse.json({ error: "A mensagem não pode ser vazia" }, { status: 400 });
    }

    if (rawMessage.length > 500) {
      return NextResponse.json(
        { error: "A mensagem pode ter no máximo 500 caracteres" },
        { status: 400 }
      );
    }

    const headerSessionId = request.headers.get("x-guest-session-id");
    const guestSessionId = headerSessionId || body.guestSessionId || crypto.randomUUID();
    if (
      !rateLimit(`chat:${guestSessionId}`, 15, 60_000) ||
      !rateLimit(`chat-ip:${clientIp(request)}`, 300, 60_000)
    ) {
      return NextResponse.json({ error: TOO_MANY_REQUESTS }, { status: 429 });
    }
    const guestName =
      (typeof body.guestName === "string" && body.guestName.trim()) || "Convidado Anônimo";
    const tableIdentifier =
      typeof body.tableIdentifier === "string" && body.tableIdentifier.trim()
        ? body.tableIdentifier.trim()
        : null;

    const messageId = crypto.randomUUID();
    const now = new Date();

    const [newMessage] = await db
      .insert(chatMessages)
      .values({
        id: messageId,
        eventId: event.id,
        guestSessionId,
        guestName,
        tableIdentifier,
        message: rawMessage,
        createdAt: now,
      })
      .returning();

    return NextResponse.json({ success: true, message: publicMessage(newMessage, guestSessionId) });
  } catch (error) {
    console.error("Error sending chat message:", error);
    return NextResponse.json({ error: "Erro ao enviar mensagem" }, { status: 500 });
  }
}
