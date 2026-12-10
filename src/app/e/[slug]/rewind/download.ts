import type { RewindPhoto } from "@/lib/rewind";

/** Saves one Photo or Video Clip to the device; opens it in a new tab when the browser refuses. */
export async function downloadMedia(photo: Pick<RewindPhoto, "id" | "url" | "guestName">): Promise<void> {
  const ext = photo.url.split("?")[0].split(".").pop() || "jpg";
  const who = (photo.guestName || "festa").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "_");
  try {
    const res = await fetch(photo.url);
    if (!res.ok) throw new Error(String(res.status));
    const blobUrl = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = `caio-e-sarah_${who}_${photo.id.slice(0, 6)}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
  } catch {
    window.open(photo.url, "_blank", "noopener");
  }
}
