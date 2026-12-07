import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { events, tables, photoQuests } from "@/db/schema";
import { DEFAULT_WEDDING_QUESTS } from "@/lib/default-quests";
import { eq } from "drizzle-orm";
import crypto from "crypto";
import { getAdminSession } from "@/lib/auth";

/** Creates an Event. Hosts only (signed admin session). */
export async function POST(request: NextRequest) {
  try {
    if (!(await getAdminSession())) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const body = await request.json();
    const { title, slug: customSlug, moderationPolicy = "immediate", uploadHours } = body;

    if (!title || typeof title !== "string" || title.trim().length === 0) {
      return NextResponse.json({ error: "Título do evento é obrigatório" }, { status: 400 });
    }

    // Generate clean slug
    let baseSlug = (customSlug || title)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "");

    if (!baseSlug) baseSlug = "evento";

    let slug = baseSlug;
    let counter = 1;
    while (true) {
      const existing = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
      if (existing.length === 0) break;
      slug = `${baseSlug}-${counter++}`;
    }

    const eventId = crypto.randomUUID();
    const hostKey = crypto.randomBytes(16).toString("hex");
    const now = new Date();

    let uploadDeadline: Date | null = null;
    if (uploadHours && Number(uploadHours) > 0) {
      uploadDeadline = new Date(now.getTime() + Number(uploadHours) * 60 * 60 * 1000);
    }

    await db.insert(events)
      .values({
        id: eventId,
        slug,
        title: title.trim(),
        hostKey,
        moderationPolicy: moderationPolicy === "approval_required" ? "approval_required" : "immediate",
        uploadDeadline,
        isUploadClosed: false,
        createdAt: now,
      });

    // Default initial tables and Photo Quests
    const defaultTables = ["Mesa 1", "Mesa 2", "Mesa 3", "Mesa 4", "Mesa 5"];
    await db.insert(tables).values(
      defaultTables.map((tableName) => ({
        id: crypto.randomUUID(),
        eventId,
        identifier: tableName,
        createdAt: now,
      }))
    );
    await db.insert(photoQuests).values(
      DEFAULT_WEDDING_QUESTS.map((q) => ({
        id: crypto.randomUUID(),
        eventId,
        title: q.title,
        description: q.description,
        icon: q.icon,
        isActive: true,
        createdAt: now,
      }))
    );

    return NextResponse.json({
      success: true,
      event: {
        id: eventId,
        slug,
        title,
        moderationPolicy,
        uploadDeadline,
        hostKey,
      },
      publicUrl: `/e/${slug}`,
      adminUrl: `/e/${slug}/admin?key=${hostKey}`,
    });
  } catch (error) {
    console.error("Error creating event:", error);
    return NextResponse.json({ error: "Erro interno ao criar evento" }, { status: 500 });
  }
}
