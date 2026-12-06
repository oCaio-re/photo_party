/**
 * Browser-side upload flow:
 * 1. Ask the server for a presigned URL (POST /upload/presign).
 * 2. PUT the file straight to object storage, reporting real progress.
 * 3. Confirm with POST /upload so the server validates and records the Photo.
 * Falls back to a multipart POST /upload when the server answers `mode: "server"`
 * (local development without R2).
 */

export interface UploadFields {
  tableId?: string | null;
  questId?: string | null;
  moment?: string | null;
  guestName?: string | null;
  message?: string | null;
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
const UPLOAD_TIMEOUT_MS = 3 * 60 * 1000;

/** A request that never got an HTTP response (offline, blocked by CORS, DNS, dropped connection). */
class UploadNetworkError extends Error {
  constructor(message: string, readonly kind: "offline" | "timeout" | "unreachable") {
    super(message);
    this.name = "UploadNetworkError";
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
  onProgress?: (fraction: number) => void
): Promise<{ status: number; responseText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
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

export async function uploadMedia(params: {
  slug: string;
  blob: Blob;
  filename: string;
  guestSessionId: string;
  fields: UploadFields;
  onProgress?: (fraction: number) => void;
}): Promise<UploadResult> {
  const { slug, blob, filename, guestSessionId, fields, onProgress } = params;
  const sessionHeaders = { "x-guest-session-id": guestSessionId };
  // Some Android browsers leave File.type empty; fall back to the extension
  const contentType = blob.type || MIME_BY_EXTENSION[filename.split(".").pop()?.toLowerCase() || ""] || "";

  const presignRes = await safeFetch("presign", `/api/events/${slug}/upload/presign`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...sessionHeaders },
    body: JSON.stringify({ contentType, size: blob.size }),
  });
  const presign = await presignRes.json().catch(() => ({}));
  if (!presignRes.ok) {
    throw new Error(presign.error || "Erro ao preparar o envio da mídia.");
  }

  if (presign.mode === "direct") {
    let put: { status: number; responseText: string } | null = null;
    try {
      put = await sendWithProgress(
        "storage PUT",
        "PUT",
        presign.uploadUrl,
        blob,
        { "Content-Type": presign.contentType },
        (f) => onProgress?.(f * 0.9)
      );
    } catch (err) {
      // Storage unreachable while the app itself answers (e.g. a bucket CORS problem):
      // small files can still go through the server instead of failing the Guest.
      const canFallBack =
        err instanceof UploadNetworkError && err.kind === "unreachable" && blob.size <= SERVER_UPLOAD_MAX_BYTES;
      if (!canFallBack) throw err;
      console.warn("[upload] direct storage upload failed, retrying through the server");
      onProgress?.(0);
      return uploadThroughServer({ slug, blob, filename, guestSessionId, fields, onProgress });
    }
    if (put.status < 200 || put.status >= 300) {
      console.error(`[upload] storage PUT answered ${put.status}`, put.responseText.slice(0, 300));
      throw new Error("O armazenamento recusou o arquivo. Tente de novo; se continuar, avise os noivos.");
    }

    const confirmRes = await safeFetch("confirm", `/api/events/${slug}/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...sessionHeaders },
      body: JSON.stringify({ key: presign.key, guestSessionId, ...fields }),
    });
    const data = await confirmRes.json().catch(() => ({}));
    if (!confirmRes.ok) {
      throw new Error(data.error || "Erro ao publicar a mídia.");
    }
    onProgress?.(1);
    return data;
  }

  return uploadThroughServer({ slug, blob, filename, guestSessionId, fields, onProgress });
}

async function uploadThroughServer(params: {
  slug: string;
  blob: Blob;
  filename: string;
  guestSessionId: string;
  fields: UploadFields;
  onProgress?: (fraction: number) => void;
}): Promise<UploadResult> {
  const { slug, blob, filename, guestSessionId, fields, onProgress } = params;
  const sessionHeaders = { "x-guest-session-id": guestSessionId };

  const formData = new FormData();
  formData.append("file", blob, filename);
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
