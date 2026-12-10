import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { events } from "@/db/schema";
import { getAdminSession } from "@/lib/auth";
import { getRewindData } from "@/lib/rewind";
import { RewindClient } from "./RewindClient";

export const dynamic = "force-dynamic";

interface RewindPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ preview?: string }>;
}

export const metadata: Metadata = {
  title: "Rewind da festa · Caio & Sarah",
  description: "Reviva o casamento de Caio & Sarah pelas fotos e vídeos dos convidados.",
};

/** Post-party Rewind: the night retold through the Guests' Photos, with downloads. */
export default async function RewindPage({ params, searchParams }: RewindPageProps) {
  const { slug } = await params;
  const { preview } = await searchParams;

  const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
  if (!event) notFound();

  // Hosts can preview with hidden Photos included (?preview=1 from the admin)
  const session = preview === "1" ? await getAdminSession() : null;
  const isPreview = Boolean(session && session.role === "host");
  const data = await getRewindData(event, { includeHidden: isPreview });

  return <RewindClient slug={event.slug} title={event.title} data={data} isPreview={isPreview} />;
}
