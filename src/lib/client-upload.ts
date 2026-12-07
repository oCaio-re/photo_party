/**
 * Browser-side upload flow:
 * 1. Ask the server for a presigned URL (POST /upload/presign).
 * 2. PUT the file straight to object storage, reporting real progress.
 * 3. Confirm with POST /upload so the server validates and records the Photo.
 * Falls back to a multipart POST /upload when the server answers `mode: "server"`
 * (local development without R2).
 * A filtered Photo can carry its unfiltered `original`, stored next to it for the
 * Host's download; it is best effort and never blocks publishing the Photo.
 *
 * Speed: steps 1-2 can start early with `stageUpload` (while the Guest still picks a
 * filter and types), so pressing send often only has step 3 left.
 */

export interface UploadFields {
  tableId?: string | null;
  questId?: string | null;
  moment?: string | null;
  guestName?: string | null;
  message?: string | null;
  filter?: string | null;
}

export interface UploadResult {
  photo?: { id: string; status?: string };
  message?: string;
}

const OFFLINE_MESSAGE =
  "Parece que você está sem internet. Confira o Wi-Fi ou os dados móveis e tente de novo.";
const TIMEOUT_MESSAGE =
  "O envio está demorando demais, provavelmente por conexão lenta. Tente de novo ou escolha um arquivo menor.";
const UNREACHABLE_MESSAGE =
  "Não conseguimos enviar seu arquivo agora. Tente de novo em instantes; se continuar, avise os noivos.";

// Vercel caps function request bodies at ~4.5MB; leave headroom for the multipart envelope
const SERVER_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
// A long video on a weak connection can take minutes; only a stalled request should fail
const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;

/** A request that never got an HTTP response (offline, blocked by CORS, DNS, dropped connection). */
class UploadNetworkError extends Error {
  constructor(message: string, readonly kind: "offline" | "timeout" | "unreachable") {
    super(message);
    this.name = "UploadNetworkError";
  }
}

class UploadAbortedError extends Error {
  constructor() {
    super("Envio cancelado.");
    this.name = "UploadAbortedError";
  }
}

function networkError(kind?: "timeout"): UploadNetworkError {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return new UploadNetworkError(OFFLINE_MESSAGE, "offline");
  }
  if (kind === "timeout") return new UploadNetworkError(TIMEOUT_MESSAGE, "timeout");
  return new UploadNetworkError(UNREACHABLE_MESSAGE, "unreachable");
}

/** fetch() that turns its bare "Failed to fetch" TypeError into a friendly Portuguese message. */
async function safeFetch(stage: string, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    console.error(`[upload] ${stage} failed without a response`, err);
    throw networkError();
  }
}

function sendWithProgress(
  stage: string,
  method: "PUT" | "POST",
  url: string,
  body: Blob | FormData,
  headers: Record<string, string>,
  onProgress?: (fraction: number) => void,
  onStart?: (xhr: XMLHttpRequest) => void
): Promise<{ status: number; responseText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    onStart?.(xhr);
    xhr.open(method, url);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => resolve({ status: xhr.status, responseText: xhr.responseText });
    xhr.onerror = () => {
      // Also what a CORS rejection from object storage looks like to the browser
      console.error(`[upload] ${stage} failed without a response (offline, CORS or dropped connection)`);
      reject(networkError());
    };
    xhr.ontimeout = () => {
      console.error(`[upload] ${stage} timed out after ${UPLOAD_TIMEOUT_MS / 1000}s`);
      reject(networkError("timeout"));
    };
    xhr.onabort = () => reject(new UploadAbortedError());
    xhr.send(body);
  });
}

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

function parseJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

interface Presign {
  mode: "direct" | "server";
  uploadUrl?: string;
  key?: string;
  contentType?: string;
}

function contentTypeOf(blob: Blob, filename: string): string {
  // Some Android browsers leave File.type empty; fall back to the extension
  return blob.type || MIME_BY_EXTENSION[filename.split(".").pop()?.toLowerCase() || ""] || "";
}

async function requestPresign(slug: string, blob: Blob, filename: string, headers: Record<string, string>): Promise<Presign> {
  const res = await safeFetch("presign", `/api/events/${slug}/upload/presign`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ contentType: contentTypeOf(blob, filename), size: blob.size }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Erro ao preparar o envio da mídia.");
  }
  return data;
}

async function putToStorage(
  stage: string,
  presign: Presign,
  blob: Blob,
  onProgress?: (fraction: number) => void,
  onStart?: (xhr: XMLHttpRequest) => void
) {
  const put = await sendWithProgress(stage, "PUT", presign.uploadUrl!, blob, { "Content-Type": presign.contentType! }, onProgress, onStart);
  if (put.status < 200 || put.status >= 300) {
    console.error(`[upload] ${stage} answered ${put.status}`, put.responseText.slice(0, 300));
    throw new Error("O armazenamento recusou o arquivo. Tente de novo; se continuar, avise os noivos.");
  }
}

/** A file on its way to object storage, started ahead of the Guest pressing send. */
export interface StagedUpload {
  readonly state: "uploading" | "stored" | "failed";
  /** Storage key once stored; null when this server stores uploads itself (local development) */
  readonly key: string | null;
  /** Fraction of the file sent so far */
  readonly progress: number;
  readonly done: Promise<string | null>;
  subscribe(listener: (fraction: number) => void): () => void;
  abort(): void;
}

// One staged upload per Blob, so the same render is never sent twice
const staged = new WeakMap<Blob, StagedUpload>();

/**
 * Starts sending `blob` to object storage now (presign + PUT) and returns a handle;
 * `uploadMedia` reuses it when the same Blob is published. Calling it again for the
 * same Blob returns the running or finished upload. Files never published are removed
 * by the cleanup cron, like any abandoned upload.
 */
export function stageUpload(slug: string, blob: Blob, filename: string, guestSessionId: string): StagedUpload {
  const existing = staged.get(blob);
  if (existing && existing.state !== "failed") return existing;

  let xhr: XMLHttpRequest | null = null;
  let aborted = false;
  const listeners = new Set<(fraction: number) => void>();
  const handle = {
    state: "uploading" as StagedUpload["state"],
    key: null as string | null,
    progress: 0,
    done: null as unknown as Promise<string | null>,
    subscribe(listener: (fraction: number) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    abort() {
      if (handle.state !== "uploading") return;
      aborted = true;
      xhr?.abort();
    },
  };

  handle.done = (async () => {
    const presign = await requestPresign(slug, blob, filename, { "x-guest-session-id": guestSessionId });
    if (presign.mode !== "direct") return null;
    if (aborted) throw new UploadAbortedError();
    await putToStorage(
      "storage PUT",
      presign,
      blob,
      (f) => {
        handle.progress = f;
        listeners.forEach((l) => l(f));
      },
      (x) => (xhr = x)
    );
    return presign.key!;
  })().then(
    (key) => {
      handle.state = "stored";
      handle.key = key;
      handle.progress = 1;
      return key;
    },
    (err) => {
      handle.state = "failed";
      if (staged.get(blob) === handle) staged.delete(blob);
      throw err;
    }
  );
  // Failures surface when the upload is awaited; a speculative one may never be
  handle.done.catch(() => {});

  staged.set(blob, handle);
  return handle;
}

/** Cancels a speculative upload that is no longer wanted (e.g. the Guest switched filters). */
export function abortStagedUpload(blob: Blob | null | undefined) {
  if (blob) staged.get(blob)?.abort();
}

/** Attaches an unfiltered original that finished uploading after its Photo was published. */
async function attachOriginalLater(slug: string, photoId: string, original: StagedUpload, guestSessionId: string) {
  try {
    const key = await original.done;
    if (!key) return;
    const res = await fetch(`/api/events/${slug}/upload/original`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-guest-session-id": guestSessionId },
      body: JSON.stringify({ photoId, key }),
    });
    if (!res.ok) console.warn("[upload] unfiltered original was not attached", res.status);
  } catch (err) {
    console.warn("[upload] unfiltered original not stored; the Host gets the filtered photo", err);
  }
}

export async function uploadMedia(params: {
  slug: string;
  blob: Blob;
  /** Unfiltered copy of a filtered Photo, kept for the Host's download */
  original?: Blob | null;
  filename: string;
  guestSessionId: string;
  fields: UploadFields;
  onProgress?: (fraction: number) => void;
}, isRetry = false): Promise<UploadResult> {
  const { slug, blob, original, filename, guestSessionId, fields, onProgress } = params;
  const sessionHeaders = { "x-guest-session-id": guestSessionId };

  // Both files travel at the same time; the Photo only waits for its own file
  const main = stageUpload(slug, blob, filename, guestSessionId);
  const originalUpload = original ? stageUpload(slug, original, "original.webp", guestSessionId) : null;

  onProgress?.(main.progress * 0.9);
  const unsubscribe = main.subscribe((f) => onProgress?.(f * 0.9));
  let mainKey: string | null;
  try {
    mainKey = await main.done;
  } catch (err) {
    // Storage unreachable while the app itself answers (e.g. a bucket CORS problem):
    // small files can still go through the server instead of failing the Guest.
    const canFallBack =
      err instanceof UploadNetworkError && err.kind === "unreachable" && blob.size <= SERVER_UPLOAD_MAX_BYTES;
    if (!canFallBack) throw err;
    console.warn("[upload] direct storage upload failed, retrying through the server");
    originalUpload?.abort();
    onProgress?.(0);
    return uploadThroughServer({ slug, blob, original, filename, guestSessionId, fields, onProgress });
  } finally {
    unsubscribe();
  }

  if (mainKey === null) {
    // No presigned uploads on this server (local development)
    return uploadThroughServer({ slug, blob, original, filename, guestSessionId, fields, onProgress });
  }

  // The original rides along when it is already stored, else it is attached afterwards
  const originalKey = originalUpload?.state === "stored" ? originalUpload.key : null;

  const confirmRes = await safeFetch("confirm", `/api/events/${slug}/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...sessionHeaders },
    body: JSON.stringify({ key: mainKey, originalKey, guestSessionId, ...fields }),
  });
  const data = await confirmRes.json().catch(() => ({}));
  staged.delete(blob);
  if (originalKey && original) staged.delete(original);

  if (!confirmRes.ok) {
    // A file staged long ago may have been cleaned up: send everything again, once
    if (!isRetry && (confirmRes.status === 409 || confirmRes.status === 400)) {
      if (original) staged.delete(original);
      return uploadMedia(params, true);
    }
    throw new Error(data.error || "Erro ao publicar a mídia.");
  }

  if (originalUpload && !originalKey && data.photo?.id) {
    void attachOriginalLater(slug, data.photo.id, originalUpload, guestSessionId);
  }
  onProgress?.(1);
  return data;
}

async function uploadThroughServer(params: {
  slug: string;
  blob: Blob;
  original?: Blob | null;
  filename: string;
  guestSessionId: string;
  fields: UploadFields;
  onProgress?: (fraction: number) => void;
}): Promise<UploadResult> {
  const { slug, blob, original, filename, guestSessionId, fields, onProgress } = params;
  const sessionHeaders = { "x-guest-session-id": guestSessionId };

  const formData = new FormData();
  formData.append("file", blob, filename);
  // Only when both still fit the server's request size limit
  if (original && blob.size + original.size <= SERVER_UPLOAD_MAX_BYTES) {
    formData.append("original", original, "original.webp");
  }
  formData.append("guestSessionId", guestSessionId);
  for (const [name, value] of Object.entries(fields)) {
    if (value) formData.append(name, value);
  }

  const res = await sendWithProgress("server upload", "POST", `/api/events/${slug}/upload`, formData, sessionHeaders, onProgress);
  const data = parseJson(res.responseText);
  if (res.status === 413) {
    throw new Error("O arquivo é grande demais para enviar agora. Tente uma foto ou um clipe menor.");
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error((data.error as string) || "Erro ao publicar a mídia.");
  }
  return data as UploadResult;
}
