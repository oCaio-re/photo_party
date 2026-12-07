/**
 * Shrinks a phone video in the browser before it is uploaded: 4K/60fps clips become
 * 1080p/30fps H.264 at ~6 Mbps (about 25MB for 30s instead of ~200MB), so they reach the
 * party over 4G in seconds. Uses the phone's hardware encoder through WebCodecs
 * (Mediabunny, loaded only when a video is picked).
 *
 * Never fails the upload: when the browser can't convert (old phone, odd file) or the
 * result isn't smaller, the original file is returned instead.
 */

/** Longest side of the converted video (1080p). */
const VIDEO_MAX_DIMENSION = 1920;
const VIDEO_BITRATE = 6_000_000;
const VIDEO_MAX_FPS = 30;
/** Files already at about our target bitrate are sent untouched. */
const SMALL_ENOUGH_BITS_PER_SECOND = 8_000_000;

export class VideoCompressionCanceled extends Error {}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export async function compressVideo(
  file: Blob,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {}
): Promise<Blob> {
  const { onProgress, signal } = options;
  if (typeof window === "undefined" || typeof VideoEncoder === "undefined") return file;

  try {
    const mb = await import("mediabunny");
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
    const track = await input.getPrimaryVideoTrack();
    if (!track) return file;

    const [duration, stats] = await Promise.all([input.computeDuration(), track.computePacketStats(120)]);
    const longSide = Math.max(track.displayWidth, track.displayHeight);
    const fps = stats.averagePacketRate;
    const alreadySmall =
      duration > 0 &&
      (file.size * 8) / duration <= SMALL_ENOUGH_BITS_PER_SECOND &&
      longSide <= VIDEO_MAX_DIMENSION &&
      fps <= VIDEO_MAX_FPS + 1;
    if (alreadySmall) return file;

    const scale = Math.min(1, VIDEO_MAX_DIMENSION / longSide);
    const width = even(track.displayWidth * scale);
    const height = even(track.displayHeight * scale);
    if (!(await mb.canEncodeVideo("avc", { width, height, bitrate: VIDEO_BITRATE }))) return file;

    const target = new mb.BufferTarget();
    const output = new mb.Output({
      // Index at the start, so the video plays while it is still downloading
      format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
      target,
    });
    const conversion = await mb.Conversion.init({
      input,
      output,
      video: {
        width,
        height,
        fit: "fill",
        codec: "avc",
        bitrate: VIDEO_BITRATE,
        ...(fps > VIDEO_MAX_FPS + 1 ? { frameRate: VIDEO_MAX_FPS } : {}),
      },
      // Phone audio (AAC) is copied as is; anything else is re-encoded to AAC
      audio: { codec: "aac" },
      showWarnings: false,
    });

    // A lost soundtrack (browser without an AAC encoder) is worse than a slower upload
    if (!conversion.isValid || conversion.discardedTracks.some((d) => d.track.type === "audio" || d.track.type === "video")) {
      return file;
    }

    const cancel = () => void conversion.cancel();
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) throw new VideoCompressionCanceled();
    if (onProgress) conversion.onProgress = (fraction) => onProgress(Math.min(1, fraction));

    try {
      await conversion.execute();
    } finally {
      signal?.removeEventListener("abort", cancel);
    }

    if (!target.buffer) return file;
    const result = new Blob([target.buffer], { type: "video/mp4" });
    return result.size < file.size ? result : file;
  } catch (error) {
    if (signal?.aborted || error instanceof VideoCompressionCanceled) throw new VideoCompressionCanceled();
    console.warn("Video compression failed, sending the original:", error);
    return file;
  }
}
