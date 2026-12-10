"use client";

import { AlertCircle, Check, RotateCcw, Video, X } from "lucide-react";

/** One Photo or Video Clip being published in the background. */
export interface UploadJob {
  id: number;
  kind: "photo" | "video";
  /** Small preview (data URL) of the photo; videos show an icon */
  thumbUrl: string | null;
  /** preparing: video being shrunk on the phone · uploading: on its way · done · error */
  status: "preparing" | "uploading" | "done" | "error";
  /** 0..1 of the current status */
  progress: number;
  error?: string;
  pendingApproval?: boolean;
}

function label(job: UploadJob): string {
  const pct = `${Math.round(job.progress * 100)}%`;
  const noun = job.kind === "video" ? "vídeo" : "foto";
  switch (job.status) {
    case "preparing":
      return `Preparando ${noun}… ${pct}`;
    case "uploading":
      return `Enviando ${noun}… ${pct}`;
    case "done":
      return job.pendingApproval ? "Enviado! Aparece após a aprovação dos noivos" : "Compartilhado!";
    case "error":
      return job.error || "Falha ao enviar.";
  }
}

/**
 * Progress of background uploads, floating over the gallery above the camera button
 * (like the bar a social app shows after you post).
 */
export function UploadProgressPills({
  jobs,
  onRetry,
  onDismiss,
}: {
  jobs: UploadJob[];
  onRetry: (id: number) => void;
  onDismiss: (id: number) => void;
}) {
  if (jobs.length === 0) return null;
  const active = jobs.some((j) => j.status === "preparing" || j.status === "uploading");

  return (
    <div className="fixed bottom-24 inset-x-0 z-40 flex flex-col items-center gap-2 px-4 pointer-events-none" aria-live="polite">
      {jobs.slice(-3).map((job) => {
        const running = job.status === "preparing" || job.status === "uploading";
        return (
          <div
            key={job.id}
            className="pointer-events-auto w-full max-w-sm bg-white text-gray-900 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.18)] border border-gray-100 overflow-hidden animate-fade-in"
          >
            <div className="flex items-center gap-3 p-2.5 pr-3">
              <span className="relative w-10 h-10 shrink-0 rounded-lg overflow-hidden bg-gray-100 flex items-center justify-center">
                {job.thumbUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={job.thumbUrl} alt="" className="w-full h-full object-cover" />
                ) : (
                  <Video className="w-5 h-5 text-gray-500" aria-hidden="true" />
                )}
                {job.status === "done" && (
                  <span className="absolute inset-0 bg-black/35 flex items-center justify-center">
                    <Check className="w-5 h-5 text-white" strokeWidth={3} aria-hidden="true" />
                  </span>
                )}
              </span>

              <div className="flex-1 min-w-0">
                <p className={`text-sm font-semibold leading-snug ${job.status === "error" ? "text-red-700" : ""}`}>
                  {job.status === "error" && <AlertCircle className="inline w-4 h-4 mr-1 -mt-0.5" aria-hidden="true" />}
                  {label(job)}
                </p>
                {running && <p className="text-[11px] text-gray-500">Pode continuar navegando, só não feche a página nem bloqueie a tela</p>}
              </div>

              {job.status === "error" && (
                <button
                  type="button"
                  onClick={() => onRetry(job.id)}
                  className="shrink-0 flex items-center gap-1 text-sm font-semibold text-[#0095f6] px-2 py-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  Tentar de novo
                </button>
              )}
              {(job.status === "error" || job.status === "done") && (
                <button
                  type="button"
                  onClick={() => onDismiss(job.id)}
                  aria-label="Fechar aviso"
                  className="shrink-0 p-1 text-gray-400 hover:text-gray-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {running && (
              <div
                className="h-1 bg-[#0095f6] transition-[width] duration-300"
                style={{ width: `${Math.max(4, Math.round(job.progress * 100))}%` }}
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(job.progress * 100)}
                aria-label={label(job)}
              />
            )}
          </div>
        );
      })}
      {active && <span className="sr-only">Envio em andamento</span>}
    </div>
  );
}
