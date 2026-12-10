"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  AlertCircle,
  Camera,
  ChevronDown,
  ChevronLeft,
  ImageIcon,
  MapPin,
  Sparkles,
  Target,
  User,
  X,
} from "lucide-react";
import { DISPLAY_MAX_DIMENSION, DISPLAY_QUALITY, canvasToBlob, filteredCopy, loadPhotoCanvas, renderFiltered } from "@/lib/client-compress";
import { preloadOverlayAssets } from "@/lib/photo-overlays";
import { DEFAULT_PHOTO_FILTER, PHOTO_FILTERS, type PhotoFilterId } from "@/lib/photo-filters";
import { Dialog } from "@/components/ui/Dialog";
import { abortStagedUpload, stageUpload, uploadMedia } from "@/lib/client-upload";
import { compressVideo } from "@/lib/client-video";
import { MAX_VIDEO_SECONDS } from "@/lib/file-security";
import { UploadProgressPills, type UploadJob } from "@/components/UploadProgressPills";
import { ensureGuestSessionId, rememberMyPhoto, useGuestIdentity } from "@/hooks/useGuestIdentity";
import {
  WeddingMomentConfig,
  DEFAULT_WEDDING_MOMENTS,
  getCurrentActiveMomentId,
} from "@/lib/moments";

function getVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    const tempUrl = URL.createObjectURL(file);
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(tempUrl);
      resolve(video.duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(tempUrl);
      reject(new Error("Erro ao ler vídeo"));
    };
    video.src = tempUrl;
  });
}

/**
 * A picked video being shrunk on the phone (see compressVideo); as soon as that ends it
 * starts uploading, so publishing usually finds it already on its way.
 */
interface VideoPrep {
  promise: Promise<Blob>;
  controller: AbortController;
  progress: number;
  listeners: Set<(fraction: number) => void>;
}

function startVideoPrep(slug: string, file: File, guestSessionId: string): VideoPrep {
  const prep: VideoPrep = {
    controller: new AbortController(),
    progress: 0,
    listeners: new Set(),
    promise: Promise.resolve(file),
  };
  prep.promise = compressVideo(file, {
    signal: prep.controller.signal,
    onProgress: (fraction) => {
      prep.progress = fraction;
      prep.listeners.forEach((listener) => listener(fraction));
    },
  }).then((blob) => {
    prep.progress = 1;
    if (!prep.controller.signal.aborted) stageUpload(slug, blob, uploadFilename(blob, "clip.mp4"), guestSessionId);
    return blob;
  });
  // Cancelling rejects it; whoever awaits it handles that
  prep.promise.catch(() => {});
  return prep;
}

function cancelVideoPrep(prep: VideoPrep) {
  prep.controller.abort();
  prep.promise.then((blob) => abortStagedUpload(blob), () => {});
}

/** The picked file keeps its name (its extension tells the type when the browser doesn't). */
function uploadFilename(blob: Blob, fallback: string): string {
  return blob instanceof File && blob.name ? blob.name : fallback;
}

interface GuestUploadModalProps {
  slug: string;
  /** Event title (e.g. "Caio & Sarah"), written on the photo by the wedding filters */
  eventTitle?: string;
  tableId?: string;
  tableName?: string;
  onUploadComplete?: () => void;
  isUploadClosed?: boolean;
  momentsConfig?: WeddingMomentConfig[];
}

export function GuestUploadModal({
  slug,
  eventTitle = "Caio & Sarah",
  tableId,
  tableName,
  onUploadComplete,
  isUploadClosed = false,
  momentsConfig = DEFAULT_WEDDING_MOMENTS,
}: GuestUploadModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [isVideo, setIsVideo] = useState(false);
  const [videoDuration, setVideoDuration] = useState<number>(0);

  // Preview shown before processing finishes, and the preview of a Video Clip
  const [initialPreviewUrl, setInitialPreviewUrl] = useState<string | null>(null);
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);

  // Photos: decoded once into a base canvas; each Photo Filter is rendered from it on demand
  // and kept, so switching back and forth is instant. "original" is the unfiltered photo.
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canFilter, setCanFilter] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState<PhotoFilterId>(DEFAULT_PHOTO_FILTER);
  const [renders, setRenders] = useState<Partial<Record<PhotoFilterId, { blob: Blob; url: string }>>>({});
  const rendersRef = useRef(renders);
  const [filterThumbs, setFilterThumbs] = useState<Partial<Record<PhotoFilterId, string>>>({});
  // Bumped on every new pick, so renders of a previous photo are dropped
  const pickTokenRef = useRef(0);
  const objectUrlsRef = useRef<string[]>([]);

  const trackUrl = (url: string) => {
    objectUrlsRef.current.push(url);
    return url;
  };
  const storeRender = (filterId: PhotoFilterId, blob: Blob) => {
    const next = { ...rendersRef.current, [filterId]: { blob, url: trackUrl(URL.createObjectURL(blob)) } };
    rendersRef.current = next;
    setRenders(next);
  };

  const renderFilter = async (filterId: PhotoFilterId, token = pickTokenRef.current) => {
    try {
      await renderFilterUnsafe(filterId, token);
    } catch (err) {
      // e.g. the wedding fonts couldn't load: fall back to the unfiltered photo
      console.warn(`Filter ${filterId} failed:`, err);
      if (token === pickTokenRef.current) setSelectedFilter((current) => (current === filterId ? "original" : current));
    }
  };

  const renderFilterUnsafe = async (filterId: PhotoFilterId, token: number) => {
    const base = baseCanvasRef.current;
    if (!base || rendersRef.current[filterId]) return;
    // Let the "applying" state paint before the pixel work blocks the main thread
    await new Promise((resolve) => setTimeout(resolve, 30));
    if (token !== pickTokenRef.current || rendersRef.current[filterId]) return;
    // The filtered copy is only for display, so it is lighter than the unfiltered original
    const blob =
      filterId === "original"
        ? await canvasToBlob(base)
        : await canvasToBlob(await renderFiltered(base, filterId, eventTitle, DISPLAY_MAX_DIMENSION), DISPLAY_QUALITY);
    if (token !== pickTokenRef.current) return;
    storeRender(filterId, blob);
  };

  // Uploads started before the Guest presses send (see stageUpload); cancelled if the
  // Guest discards the photo or moves on to another filter
  const stagedOriginalRef = useRef<Blob | null>(null);
  const stagedFilteredRef = useRef<Blob | null>(null);
  const videoPrepRef = useRef<VideoPrep | null>(null);
  const [videoPrepProgress, setVideoPrepProgress] = useState<number | null>(null);
  const abortSpeculativeUploads = () => {
    abortStagedUpload(stagedOriginalRef.current);
    abortStagedUpload(stagedFilteredRef.current);
    stagedOriginalRef.current = null;
    stagedFilteredRef.current = null;
    if (videoPrepRef.current) cancelVideoPrep(videoPrepRef.current);
    videoPrepRef.current = null;
    setVideoPrepProgress(null);
  };

  const activeFilter: PhotoFilterId = canFilter ? selectedFilter : "original";
  const activeBlob = isVideo ? videoBlob : renders[activeFilter]?.blob ?? null;
  const displayPreviewUrl = (isVideo ? null : renders[activeFilter]?.url ?? renders.original?.url) || initialPreviewUrl;
  const isApplyingFilter = Boolean(file) && !isVideo && canFilter && !renders[activeFilter];

  // Name typed in this form; until edited, it shows the name remembered on this device
  const { guestName: savedGuestName, setGuestName: saveGuestName } = useGuestIdentity();
  const [guestNameDraft, setGuestNameDraft] = useState<string | null>(null);
  const guestName = guestNameDraft ?? savedGuestName;
  const [message, setMessage] = useState("");

  const [quests, setQuests] = useState<Array<{ id: string; title: string; icon: string | null }>>([]);
  const [selectedQuestId, setSelectedQuestId] = useState<string | null>(null);

  const moments = momentsConfig && momentsConfig.length > 0 ? momentsConfig : DEFAULT_WEDDING_MOMENTS;
  const [selectedMoment, setSelectedMoment] = useState<string>(() => getCurrentActiveMomentId(moments));
  // Screens of the flow, as in a social app: pick → edit (filters) → share (caption) → success
  const [step, setStep] = useState<"edit" | "share">("edit");

  // Fonts and peonies of the wedding filters, fetched as soon as the flow opens
  useEffect(() => {
    if (isOpen) preloadOverlayAssets();
  }, [isOpen]);

  // Fetch available quests
  useEffect(() => {
    fetch(`/api/events/${slug}/quests`)
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.quests)) {
          setQuests(data.quests);
        }
      })
      .catch(() => {});
  }, [slug]);

  // Listen for fulfill quest triggers
  useEffect(() => {
    const handleQuestEvent = (e: Event) => {
      const ce = e as CustomEvent<{ quest: { id: string; title: string; icon?: string | null } }>;
      if (ce.detail?.quest) {
        setSelectedQuestId(ce.detail.quest.id);
        // With uploads closed the inputs are not rendered: open the notice instead
        if (cameraInputRef.current) cameraInputRef.current.click();
        else setIsOpen(true);
      }
    };
    window.addEventListener("photo_party_fulfill_quest", handleQuestEvent);
    return () => {
      window.removeEventListener("photo_party_fulfill_quest", handleQuestEvent);
    };
  }, []);

  // Listen for open-upload-modal custom event from gallery header or moment teasers
  useEffect(() => {
    const handleOpen = (e: Event) => {
      const ce = e as CustomEvent<{ moment?: string }>;
      if (ce.detail?.moment) {
        setSelectedMoment(ce.detail.moment);
      }
      setIsOpen(true);
    };
    window.addEventListener("open-upload-modal", handleOpen);
    return () => window.removeEventListener("open-upload-modal", handleOpen);
  }, []);

  const [isCompressing, setIsCompressing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Publishing happens in the background, as in a social app: the flow closes right away
  // and small progress pills over the gallery follow each upload
  const [jobs, setJobs] = useState<UploadJob[]>([]);
  const jobRunnersRef = useRef(new Map<number, () => Promise<void>>());
  const jobIdRef = useRef(0);
  const updateJob = (id: number, patch: Partial<UploadJob>) =>
    setJobs((current) => current.map((job) => (job.id === id ? { ...job, ...patch } : job)));
  const removeJob = (id: number) => {
    jobRunnersRef.current.delete(id);
    setJobs((current) => current.filter((job) => job.id !== id));
  };
  const isUploading = jobs.some((job) => job.status === "preparing" || job.status === "uploading");

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const cleanupUrls = () => {
    objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    objectUrlsRef.current = [];
  };

  // Revoke every preview URL on unmount
  useEffect(() => () => objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    e.target.value = "";
    if (!selectedFile) return;

    cleanupUrls();
    abortSpeculativeUploads();
    const token = ++pickTokenRef.current;
    baseCanvasRef.current = null;
    rendersRef.current = {};
    setRenders({});
    setFilterThumbs({});
    setCanFilter(false);
    setVideoBlob(null);
    setErrorMessage(null);
    setStep("edit");
    setFile(selectedFile);

    // Instant preview while the photo is processed
    const initUrl = trackUrl(URL.createObjectURL(selectedFile));
    setInitialPreviewUrl(initUrl);
    setIsOpen(true);

    const isVid = selectedFile.type.startsWith("video/");
    if (isVid) {
      setIsVideo(true);
      try {
        const dur = await getVideoDuration(selectedFile);
        if (dur > MAX_VIDEO_SECONDS + 0.5) {
          setErrorMessage(
            `Vídeos podem ter até ${MAX_VIDEO_SECONDS} segundos, e este tem ${Math.round(dur)}s. ` +
              `Grave um clipe mais curto ou corte este no editor do celular e tente de novo.`
          );
          return;
        }

        setVideoDuration(dur);
        setVideoBlob(selectedFile);
        // Shrink it and start sending right away, while the Guest writes the caption
        const prep = startVideoPrep(slug, selectedFile, ensureGuestSessionId());
        videoPrepRef.current = prep;
        setVideoPrepProgress(0);
        prep.listeners.add((fraction) => {
          if (token === pickTokenRef.current) setVideoPrepProgress(fraction);
        });
        prep.promise.then(
          () => token === pickTokenRef.current && setVideoPrepProgress(null),
          () => {}
        );
        return;
      } catch {
        setErrorMessage("Não foi possível carregar os metadados do vídeo. Verifique se o formato é válido.");
        return;
      }
    }

    setIsVideo(false);
    setVideoDuration(0);

    try {
      setIsCompressing(true);
      const base = await loadPhotoCanvas(selectedFile);
      if (token !== pickTokenRef.current) return;
      baseCanvasRef.current = base;

      // Small previews of every Photo Filter for the picker
      const thumbBase = filteredCopy(base, "original", 200);
      const thumbs: Partial<Record<PhotoFilterId, string>> = {};
      await Promise.all(
        PHOTO_FILTERS.map(async ({ id }) => {
          // A wedding overlay that fails to draw (e.g. offline) only costs its thumbnail
          const thumb = await renderFiltered(thumbBase, id, eventTitle).catch(() => null);
          if (thumb) thumbs[id] = thumb.toDataURL("image/jpeg", 0.8);
        })
      );
      if (token !== pickTokenRef.current) return;
      setFilterThumbs(thumbs);

      const originalBlob = await canvasToBlob(base);
      if (token !== pickTokenRef.current) return;
      storeRender("original", originalBlob);
      setCanFilter(true);
      // Start sending the unfiltered photo right away, while the Guest picks a filter and types
      stagedOriginalRef.current = originalBlob;
      stageUpload(slug, originalBlob, "original.webp", ensureGuestSessionId());
      // Keeps the filter the Guest chose for their previous photo
      await renderFilter(selectedFilter, token);
    } catch (err) {
      console.warn("Client processing failed, sending the original file:", err);
      if (token !== pickTokenRef.current) return;
      baseCanvasRef.current = null;
      setCanFilter(false);
      const next = { original: { blob: selectedFile as Blob, url: initUrl } };
      rendersRef.current = next;
      setRenders(next);
    } finally {
      if (token === pickTokenRef.current) setIsCompressing(false);
    }
  };

  const resetForm = () => {
    cleanupUrls();
    abortSpeculativeUploads();
    pickTokenRef.current++;
    baseCanvasRef.current = null;
    rendersRef.current = {};
    setRenders({});
    setFilterThumbs({});
    setCanFilter(false);
    setFile(null);
    setIsVideo(false);
    setVideoDuration(0);
    setInitialPreviewUrl(null);
    setVideoBlob(null);
    setErrorMessage(null);
    setSelectedQuestId(null);
    setStep("edit");
    // File inputs need no reset: handleFileChange clears their value on every pick
  };

  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const closeModal = () => {
    resetForm();
    setMessage("");
    setConfirmDiscard(false);
    setIsOpen(false);
  };

  /** Drops the current photo and caption, back to the "new post" screen. */
  const discardDraft = () => {
    resetForm();
    setMessage("");
    setConfirmDiscard(false);
  };

  // Back arrow, Escape and the system back gesture walk the flow backwards; leaving the
  // editor asks first
  const handleBack = () => {
    if (confirmDiscard) return setConfirmDiscard(false);
    if (!file) return closeModal();
    if (step === "share") return setStep("edit");
    setConfirmDiscard(true);
  };

  // Filter picking, as in a photo app: tap a thumbnail, swipe across the photo,
  // or press and hold the photo to compare with the unfiltered original
  const filterStripRef = useRef<HTMLDivElement>(null);
  const [flash, setFlash] = useState<{ name: string; key: number } | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const gestureRef = useRef<{ x: number; y: number; holdTimer: ReturnType<typeof setTimeout> } | null>(null);

  const selectFilter = (filterId: PhotoFilterId) => {
    setSelectedFilter(filterId);
    void renderFilter(filterId);
    const name = PHOTO_FILTERS.find((f) => f.id === filterId)?.name ?? "";
    setFlash({ name, key: Date.now() });
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setFlash(null), 900);
    filterStripRef.current
      ?.querySelector(`[data-filter="${filterId}"]`)
      ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };

  const onPhotoPointerDown = (e: React.PointerEvent) => {
    if (isVideo || !canFilter) return;
    const holdTimer = setTimeout(() => setShowOriginal(true), 250);
    gestureRef.current = { x: e.clientX, y: e.clientY, holdTimer };
  };
  const onPhotoPointerMove = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    if (g && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 10) clearTimeout(g.holdTimer);
  };
  const onPhotoPointerEnd = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    gestureRef.current = null;
    setShowOriginal(false);
    if (!g) return;
    clearTimeout(g.holdTimer);
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
    const index = PHOTO_FILTERS.findIndex((f) => f.id === activeFilter);
    const next = PHOTO_FILTERS[index + (dx < 0 ? 1 : -1)];
    if (next) selectFilter(next.id);
  };

  // Leaving the page mid-upload would abort it: let the browser ask first
  useEffect(() => {
    if (!isUploading) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isUploading]);

  // Once the Guest settles on a filter for a second, start sending that version too
  const filteredBlob = !isVideo && activeFilter !== "original" ? renders[activeFilter]?.blob ?? null : null;
  useEffect(() => {
    if (stagedFilteredRef.current && stagedFilteredRef.current !== filteredBlob) {
      abortStagedUpload(stagedFilteredRef.current);
      stagedFilteredRef.current = null;
    }
    if (!filteredBlob) return;
    const timer = setTimeout(() => {
      stagedFilteredRef.current = filteredBlob;
      stageUpload(slug, filteredBlob, "photo.webp", ensureGuestSessionId());
    }, 1000);
    return () => clearTimeout(timer);
  }, [filteredBlob, slug]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const prep = isVideo ? videoPrepRef.current : null;
    const ready: Promise<Blob> | null = prep ? prep.promise : activeBlob ? Promise.resolve(activeBlob) : null;
    if (!ready) {
      setErrorMessage("Por favor, selecione uma foto ou clipe de vídeo.");
      return;
    }

    const guestSessionId = ensureGuestSessionId();
    if (guestName.trim()) saveGuestName(guestName.trim());

    const id = ++jobIdRef.current;
    const kind = isVideo ? "video" : "photo";
    // The unfiltered photo goes along so the Host can download it without the filter
    const original = !isVideo && activeFilter !== "original" ? renders.original?.blob ?? null : null;
    const fields = {
      tableId,
      questId: selectedQuestId,
      moment: selectedMoment,
      guestName: guestName.trim(),
      message: message.trim(),
      filter: isVideo ? null : activeFilter,
    };

    const run = async () => {
      let stopListening = () => {};
      try {
        if (prep && prep.progress < 1) {
          updateJob(id, { status: "preparing", progress: prep.progress, error: undefined });
          const listener = (fraction: number) => updateJob(id, { progress: fraction });
          prep.listeners.add(listener);
          stopListening = () => prep.listeners.delete(listener);
        }
        const blob = await ready;
        stopListening();
        updateJob(id, { status: "uploading", progress: 0, error: undefined });

        const data = await uploadMedia({
          slug,
          blob,
          original,
          filename: uploadFilename(blob, isVideo ? "clip.mp4" : "photo.webp"),
          guestSessionId,
          fields,
          onProgress: (fraction) => updateJob(id, { progress: fraction }),
        });
        if (data.photo?.id) rememberMyPhoto(data.photo.id);
        updateJob(id, { status: "done", progress: 1, pendingApproval: data.photo?.status === "pending" });
        onUploadComplete?.();
        setTimeout(() => removeJob(id), 5000);
      } catch (err: unknown) {
        stopListening();
        updateJob(id, {
          status: "error",
          error: err instanceof Error && err.message ? err.message : "Falha ao enviar. Tente novamente.",
        });
      }
    };

    jobRunnersRef.current.set(id, run);
    setJobs((current) => [
      ...current,
      { id, kind, thumbUrl: isVideo ? null : filterThumbs[activeFilter] ?? null, status: "uploading", progress: 0 },
    ]);

    // The uploads now belong to the job: closing the flow must not cancel them
    stagedOriginalRef.current = null;
    stagedFilteredRef.current = null;
    videoPrepRef.current = null;
    closeModal();
    window.dispatchEvent(new CustomEvent("photo_party_switch_tab", { detail: { tab: "gallery" } }));
    void run();
  };

  const retryJob = (id: number) => void jobRunnersRef.current.get(id)?.();

  const view = !file ? "pick" : step;

  if (isUploadClosed) {
    // Buttons elsewhere (moments, quests) still fire the open event; answer them instead of doing nothing
    return isOpen ? (
      <Dialog
        onRequestClose={() => setIsOpen(false)}
        labelledBy="uploads-closed-title"
        className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl text-center"
      >
        <h3 id="uploads-closed-title" className="text-lg font-bold text-gray-900">
          Os envios foram encerrados
        </h3>
        <p className="text-sm text-gray-600 mt-2 leading-relaxed">
          Os noivos já fecharam o álbum para novas fotos. Você ainda pode ver, curtir e salvar todas as fotos da festa.
        </p>
        <button
          type="button"
          data-autofocus
          onClick={() => setIsOpen(false)}
          className="mt-5 w-full py-3 rounded-2xl bg-marsala-ink hover:bg-marsala-ink-hover text-white text-sm font-semibold"
        >
          Ver as fotos
        </button>
      </Dialog>
    ) : null;
  }

  return (
    <>
      {/* Hidden Camera Input (prompts native camera) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Tirar foto com a câmera"
      />

      {/* Hidden Video Input (records short video clip) */}
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Gravar clipe de vídeo"
      />

      {/* Hidden Gallery Input (opens gallery / photo & video library) */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Escolher foto ou vídeo da galeria"
      />

      <UploadProgressPills jobs={jobs} onRetry={retryJob} onDismiss={removeJob} />

      {/* Centered Floating Upload Pill Button */}
      {!isUploadClosed && (
        <div className="fixed bottom-6 inset-x-0 z-40 flex items-center justify-center pointer-events-none px-4">
          <button
            id="guest-upload-button"
            type="button"
            onClick={() => setIsOpen(true)}
            className="pointer-events-auto flex items-center gap-2 bg-marsala-ink hover:bg-marsala-ink-hover active:scale-95 text-white px-7 py-3.5 rounded-full shadow-[0_10px_25px_rgba(203,125,135,0.45)] transition-all duration-200 font-semibold text-sm sm:text-base tracking-wide cursor-pointer border border-white/20"
            title="Tirar foto ou enviar para o telão"
          >
            <Camera className="w-5 h-5 text-white" />
            <span>Tirar Foto</span>
            {tableName && (
              <span className="text-[11px] bg-black/25 text-white px-2.5 py-0.5 rounded-full ml-0.5 font-medium">
                {tableName}
              </span>
            )}
          </button>
        </div>
      )}

      {/* Upload flow: full screen, camera-app style */}
      {isOpen && (
        <Dialog
          onRequestClose={handleBack}
          labelledBy="upload-dialog-title"
          variant="fullscreen"
          backdropClassName="bg-black sm:bg-black/80"
          className={`flex flex-col overflow-hidden ${
            view === "share" ? "bg-white text-gray-900" : "bg-black text-white"
          }`}
        >
          {view === "pick" && (
            <>
              {/* A soft photo backdrop, not black: a black screen reads as a camera that failed to open */}
              <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/bg_photo_couple.jpg" alt="" className="w-full h-full object-cover object-[center_35%] scale-110 blur-xl opacity-70" />
                <div className="absolute inset-0 bg-gradient-to-b from-[#3f4633]/70 via-[#5a3a40]/55 to-black/85" />
              </div>
              <div className="relative flex items-center justify-between h-14 px-1.5 shrink-0">
                <button type="button" onClick={closeModal} aria-label="Fechar" className="p-2.5 cursor-pointer">
                  <X className="w-7 h-7" />
                </button>
                <h3 id="upload-dialog-title" className="text-base font-semibold">
                  Nova publicação
                </h3>
                <span className="w-12" />
              </div>

              <div className="relative flex-1 flex flex-col items-center justify-center text-center px-8">
                <span className="w-20 h-20 rounded-full bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center">
                  <Camera className="w-10 h-10 text-white" strokeWidth={1.5} aria-hidden="true" />
                </span>
                <p className="mt-5 text-xl font-semibold">Compartilhe um momento</p>
                <p className="mt-1.5 text-sm text-white/80">
                  {tableName ? `Da ${tableName} direto para o telão da festa` : "Direto para o telão da festa"}
                </p>
                <p className="mt-4 text-xs text-white/85 bg-white/15 rounded-full px-3.5 py-1.5">
                  Fotos ou vídeos de até {MAX_VIDEO_SECONDS} segundos
                </p>
              </div>

              {/* Points at the shutter: the camera only opens after this tap */}
              <div className="relative shrink-0 flex flex-col items-center px-8" aria-hidden="true">
                <p className="text-sm font-semibold text-[#3f4633] bg-white rounded-full px-4 py-2 shadow-lg">
                  Toque no botão branco para abrir a câmera
                </p>
                <ChevronDown className="w-6 h-6 text-white mt-1 animate-bounce" />
              </div>

              {/* Camera bar: gallery · shutter · video */}
              <div className="relative shrink-0 grid grid-cols-3 items-center px-8 pt-2 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="justify-self-start flex flex-col items-center gap-1.5 cursor-pointer"
                >
                  <span className="w-11 h-11 rounded-lg border-2 border-white flex items-center justify-center">
                    <ImageIcon className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <span className="text-[11px] text-white/80">Galeria</span>
                </button>
                <button
                  type="button"
                  data-autofocus
                  onClick={() => cameraInputRef.current?.click()}
                  aria-label="Abrir a câmera para tirar foto"
                  className="relative justify-self-center w-20 h-20 rounded-full border-[5px] border-white p-1 cursor-pointer active:scale-95 transition-transform"
                >
                  <span className="absolute -inset-2 rounded-full border-2 border-white/60 animate-ping" aria-hidden="true" />
                  <span className="block w-full h-full rounded-full bg-white" />
                </button>
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="justify-self-end flex flex-col items-center gap-1.5 cursor-pointer"
                >
                  <span className="w-11 h-11 rounded-full border-2 border-white flex items-center justify-center">
                    <span className="w-4 h-4 rounded-full bg-red-500" />
                  </span>
                  <span className="text-[11px] text-white/80">Vídeo · até 30s</span>
                </button>
              </div>
            </>
          )}

          {view === "edit" && (
            <>
              <div className="flex items-center justify-between h-14 px-1.5 shrink-0">
                <button type="button" onClick={handleBack} aria-label="Voltar" className="p-2 cursor-pointer">
                  <ChevronLeft className="w-8 h-8" />
                </button>
                <h3 id="upload-dialog-title" className="sr-only">
                  {isVideo ? "Seu vídeo" : "Escolha um filtro"}
                </h3>
                <button
                  type="button"
                  onClick={() => setStep("share")}
                  disabled={Boolean(errorMessage)}
                  className="px-3 py-2 text-base font-semibold text-[#4cb5f9] disabled:text-white/30 cursor-pointer disabled:cursor-default"
                >
                  Avançar
                </button>
              </div>

              {errorMessage && (
                <div role="alert" className="mx-4 mb-3 flex items-start gap-2 text-sm bg-white/10 text-white p-3 rounded-xl">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" aria-hidden="true" />
                  <div>
                    <p>{errorMessage}</p>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="mt-1.5 font-semibold text-[#4cb5f9] cursor-pointer"
                    >
                      Escolher outro arquivo
                    </button>
                  </div>
                </div>
              )}

              {/* The photo: swipe to change filter, press and hold to see the original */}
              <div
                className="relative flex-1 min-h-0 flex items-center justify-center select-none"
                style={{ touchAction: isVideo ? "auto" : "none" }}
                onPointerDown={onPhotoPointerDown}
                onPointerMove={onPhotoPointerMove}
                onPointerUp={onPhotoPointerEnd}
                onPointerCancel={onPhotoPointerEnd}
                onContextMenu={(e) => e.preventDefault()}
              >
                {isVideo ? (
                  <video
                    src={displayPreviewUrl || ""}
                    controls
                    autoPlay
                    playsInline
                    loop
                    className="max-w-full max-h-full object-contain"
                  />
                ) : (
                  displayPreviewUrl && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={(showOriginal && renders.original?.url) || displayPreviewUrl}
                      alt="Sua foto"
                      draggable={false}
                      className="max-w-full max-h-full object-contain pointer-events-none"
                    />
                  )
                )}

                {(isCompressing || isApplyingFilter) && (
                  <span className="absolute top-3 right-3 w-6 h-6 rounded-full border-2 border-white/30 border-t-white animate-spin" aria-label="Aplicando filtro" />
                )}

                {showOriginal && (
                  <span className="absolute top-3 left-1/2 -translate-x-1/2 text-xs font-semibold bg-black/60 px-3 py-1 rounded-full">
                    Original
                  </span>
                )}

                {flash && !showOriginal && (
                  <span
                    key={flash.key}
                    className="absolute inset-0 flex items-center justify-center pointer-events-none text-3xl font-semibold drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)] animate-filter-flash"
                    aria-hidden="true"
                  >
                    {flash.name}
                  </span>
                )}
              </div>

              {/* Filter strip */}
              {!isVideo && (
                <div className="shrink-0 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                  <div
                    ref={filterStripRef}
                    role="radiogroup"
                    aria-label="Filtro da foto"
                    className="flex gap-3 overflow-x-auto px-4 scrollbar-none"
                  >
                    {PHOTO_FILTERS.map(({ id, name }) => {
                      const isSelected = activeFilter === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          data-filter={id}
                          disabled={!canFilter}
                          onClick={() => selectFilter(id)}
                          className="shrink-0 flex flex-col items-center gap-1.5 cursor-pointer disabled:cursor-default"
                        >
                          <span className={`text-xs ${isSelected ? "font-semibold text-white" : "text-white/55"}`}>{name}</span>
                          <span
                            className={`block w-[74px] h-[74px] overflow-hidden bg-white/10 transition-transform ${
                              isSelected ? "ring-2 ring-white scale-[1.04]" : ""
                            } ${canFilter ? "" : "animate-pulse"}`}
                          >
                            {filterThumbs[id] && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img src={filterThumbs[id]} alt="" className="w-full h-full object-cover" />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-3 text-center text-[11px] text-white/45">
                    Deslize na foto para trocar · segure para ver a original
                  </p>
                </div>
              )}
              {isVideo && !errorMessage && (
                <p className="shrink-0 text-center text-xs text-white/60 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                  Clipe de {Math.round(videoDuration)}s
                  {videoPrepProgress !== null && ` · otimizando para envio rápido… ${Math.round(videoPrepProgress * 100)}%`}
                </p>
              )}
            </>
          )}

          {view === "share" && (
            <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
              <div className="relative flex items-center justify-between h-14 px-1.5 shrink-0 border-b border-gray-200">
                <button
                  type="button"
                  onClick={handleBack}
                  aria-label="Voltar"
                  className="p-2 cursor-pointer"
                >
                  <ChevronLeft className="w-8 h-8" />
                </button>
                <h3 id="upload-dialog-title" className="text-base font-semibold">
                  Nova publicação
                </h3>
                <span className="w-12" />
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
                {/* Caption next to the thumbnail */}
                <div className="flex gap-3 p-4">
                  <div className="w-16 h-20 shrink-0 bg-gray-100 overflow-hidden">
                    {isVideo ? (
                      <video src={displayPreviewUrl || ""} muted playsInline className="w-full h-full object-cover" />
                    ) : (
                      displayPreviewUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={displayPreviewUrl} alt="" className="w-full h-full object-cover" />
                      )
                    )}
                  </div>
                  <textarea
                    id="upload-message"
                    aria-label="Dedicatória para os noivos"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Escreva uma dedicatória para os noivos..."
                    rows={4}
                    maxLength={400}
                    className="flex-1 text-base text-gray-900 placeholder:text-gray-400 resize-none outline-none bg-transparent"
                  />
                </div>

                <div className="border-t border-gray-200 divide-y divide-gray-200">
                  <label htmlFor="upload-guest-name" className="flex items-center gap-3 px-4 py-3.5 cursor-text">
                    <User className="w-6 h-6 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                    <span className="text-[15px] shrink-0">Seu nome</span>
                    <input
                      id="upload-guest-name"
                      type="text"
                      autoComplete="name"
                      value={guestName}
                      onChange={(e) => setGuestNameDraft(e.target.value)}
                      placeholder="Opcional"
                      maxLength={100}
                      className="flex-1 min-w-0 text-right text-base text-gray-900 placeholder:text-gray-400 outline-none bg-transparent"
                    />
                  </label>

                  <div className="px-4 py-3.5">
                    <div className="flex items-center gap-3">
                      <Sparkles className="w-6 h-6 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                      <span className="text-[15px]">Momento</span>
                      <span className="ml-auto text-[15px] text-gray-500 truncate">
                        {moments.find((m) => m.id === selectedMoment)?.icon}{" "}
                        {moments.find((m) => m.id === selectedMoment)?.name || "Geral"}
                      </span>
                    </div>
                    <div className="flex gap-2 overflow-x-auto mt-3 -mx-4 px-4 scrollbar-none" role="radiogroup" aria-label="Momento da festa">
                      {moments.map((m) => {
                        const isSelected = selectedMoment === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => setSelectedMoment(m.id)}
                            className={`shrink-0 px-3 py-1.5 rounded-lg text-sm whitespace-nowrap cursor-pointer transition-colors ${
                              isSelected ? "bg-gray-900 text-white font-semibold" : "bg-gray-100 text-gray-800 hover:bg-gray-200"
                            }`}
                          >
                            {m.icon} {m.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {quests.length > 0 && (
                    <label htmlFor="upload-quest" className="flex items-center gap-3 px-4 py-3.5">
                      <Target className="w-6 h-6 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                      <span className="text-[15px] shrink-0">Desafio</span>
                      <select
                        id="upload-quest"
                        value={selectedQuestId || ""}
                        onChange={(e) => setSelectedQuestId(e.target.value || null)}
                        className="flex-1 min-w-0 text-right text-base text-gray-500 bg-transparent outline-none appearance-none cursor-pointer"
                        dir="rtl"
                      >
                        <option value="">Nenhum</option>
                        {quests.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.icon || "🎯"} {q.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {tableName && (
                    <div className="flex items-center gap-3 px-4 py-3.5">
                      <MapPin className="w-6 h-6 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                      <span className="text-[15px]">Mesa</span>
                      <span className="ml-auto text-[15px] text-gray-500">{tableName}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="shrink-0 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-100 space-y-2.5">
                {errorMessage && (
                  <div role="alert" className="flex items-start gap-2 text-sm text-red-700 bg-red-50 p-3 rounded-lg">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{errorMessage}</span>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={!activeBlob || isCompressing || isApplyingFilter}
                  className="w-full py-3 rounded-lg bg-[#0095f6] hover:bg-[#1877f2] disabled:opacity-60 text-white text-[15px] font-semibold transition-colors cursor-pointer disabled:cursor-default"
                >
                  {isCompressing || isApplyingFilter ? "Preparando…" : "Compartilhar"}
                </button>
                <p className="text-center text-xs text-gray-400">
                  Vai para a galeria e para o telão da festa
                </p>
              </div>
            </form>
          )}

          {/* "Discard post?" action sheet */}
          {confirmDiscard && (
            <div
              className="absolute inset-0 z-10 bg-black/60 flex items-end sm:items-center justify-center animate-fade-in"
              onClick={() => setConfirmDiscard(false)}
            >
              <div
                role="alertdialog"
                aria-labelledby="discard-title"
                aria-describedby="discard-description"
                className="w-full sm:max-w-xs bg-white text-gray-900 rounded-t-2xl sm:rounded-2xl text-center overflow-hidden pb-[env(safe-area-inset-bottom)]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-6 pt-6 pb-5">
                  <p id="discard-title" className="text-lg font-semibold">
                    Descartar publicação?
                  </p>
                  <p id="discard-description" className="mt-1 text-sm text-gray-500">
                    Se você sair agora, a foto e a dedicatória não serão salvas.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={discardDraft}
                  className="w-full py-3.5 border-t border-gray-200 text-[15px] font-semibold text-red-600 cursor-pointer"
                >
                  Descartar
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => setConfirmDiscard(false)}
                  className="w-full py-3.5 border-t border-gray-200 text-[15px] cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
