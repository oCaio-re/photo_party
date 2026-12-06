import { redirect } from "next/navigation";
import { db } from "@/db";
import { events } from "@/db/schema";
import { desc } from "drizzle-orm";
import { getAdminSession } from "@/lib/auth";
import { AdminLoginClient } from "./AdminLoginClient";

export const dynamic = "force-dynamic";

/**
 * Root of the app: Host login. Once signed in, the Host is sent to the single
 * admin panel at /e/[slug]/admin of the flagship Event, so there is only one
 * place that loads admin data.
 */
export default async function HomePage() {
  const session = await getAdminSession();

  // Flagship wedding event "caio-e-sarah", or the latest event
  const allEvents = await db.select().from(events).orderBy(desc(events.createdAt));
  const event = allEvents.find((e) => e.slug === "caio-e-sarah") || allEvents[0];

  if (!session) {
    // Guests who land here by mistake get a shortcut to the Event page
    return <AdminLoginClient eventSlug={event?.slug} eventTitle={event?.title} />;
  }

  if (!event) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-white text-gray-900">
        <p className="text-sm text-gray-500">Nenhum evento encontrado no banco de dados.</p>
      </div>
    );
  }

  redirect(`/e/${event.slug}/admin`);
}
