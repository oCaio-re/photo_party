"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Heart, Pause, Play, RotateCcw, Volume2, VolumeX, X } from "lucide-react";
import type { RewindChapter, RewindPhoto } from "@/lib/rewind";
import { downloadMedia } from "./download";
import { MadeByCredit } from "@/components/MadeByCredit";

export type StorySegment =
  | { kind: "title"; chapter: RewindChapter; chapterNumber: number }
  | { kind: "media"; photo: RewindPhoto; chapter?: RewindChapter }
  | { kind: "end" };

const TITLE_MS = 3200;
const PHOTO_MS = 5500;
const MAX_VIDEO_MS = 30_000;
const HOLD_MS = 220;

interface RewindStoriesProps {
  segments: StorySegment[];
  startIndex?: number;
  /** Stories advance on their own; the gallery viewer waits for taps. */
  autoplay: boolean;
  coverUrl: (chapter: RewindChapter) => string | undefined;
  onClose: () => void;
  onSeeAll?: () => void;
}

/** Group of a segment for the progress bars: its chapter in Stories, everything in the gallery viewer. */
function groupKey(segment: StorySegment, autoplay: boolean): string {
  if (!autoplay) return "all";
  if (segment.kind === "end") return "end";
  return segment.chapter?.id ?? "all";
}

export function RewindStories({ segments, startIndex = 0, autoplay, coverUrl, onClose, onSeeAll }: RewindStoriesProps) {
  const [index, setIndex] = useState(startIndex);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pointer = useRef<{ x: number; y: number; t: number; held: boolean; timer?: ReturnType<typeof setTimeout> } | null>(null);

  const segment = segments[index];
  const isVideo = segment?.kind === "media" && segment.photo.mediaType === "video";

  const indexRef = useRef(startIndex);
  const go = useCallback(
    (delta: number) => {
      const next = Math.max(0, indexRef.current + delta);
      if (next >= segments.length) {
        if (autoplay) onClose();
        return;
      }
      indexRef.current = next;
      setProgress(0);
      setIndex(next);
    },
    [segments.length, autoplay, onClose]
  );
  const jumpTo = (next: number) => {
    indexRef.current = next;
    setProgress(0);
    setIndex(next);
  };

  // Timed advance for title cards and photos (videos advance when they end)
  useEffect(() => {
    if (!autoplay || !segment || isVideo || segment.kind === "end" || paused) return;
    const duration = segment.kind === "title" ? TITLE_MS : PHOTO_MS;
    let start = performance.now() - progress * duration;
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      setProgress(p);
      if (p >= 1) {
        go(1);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      start = 0;
    };
    // progress is read once to resume where a pause left off
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, paused, autoplay, isVideo, go]);

  // One persistent <video>: once sound is allowed by the opening tap, later clips keep it
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!isVideo || segment.kind !== "media") {
      video.pause();
      return;
    }
    if (video.dataset.src !== segment.photo.url) {
      video.dataset.src = segment.photo.url;
      video.src = segment.photo.url;
    }
    video.muted = muted;
    if (paused) {
      video.pause();
      return;
    }
    video.play().catch(() => {
      // Autoplay with sound refused: keep going muted, the speaker button turns it on
      video.muted = true;
      setMuted(true);
      video.play().catch(() => {});
    });
  }, [index, isVideo, segment, muted, paused]);

  const onVideoTime = () => {
    const video = videoRef.current;
    if (!video || !autoplay) return;
    const duration = Math.min(video.duration || 0, MAX_VIDEO_MS / 1000);
    if (!duration) return;
    setProgress(Math.min(1, video.currentTime / duration));
    if (video.currentTime >= MAX_VIDEO_MS / 1000) go(1);
  };

  // Warm the next photo
  useEffect(() => {
    const next = segments[index + 1];
    if (next?.kind === "media" && next.photo.mediaType === "photo") new Image().src = next.photo.url;
    if (next?.kind === "title") {
      const url = coverUrl(next.chapter);
      if (url) new Image().src = url;
    }
  }, [index, segments, coverUrl]);

  // Keyboard, scroll lock
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [go, onClose]);

  // Tap left/right to navigate, hold to pause, swipe down to close
  const onPointerDown = (e: React.PointerEvent) => {
    const state = { x: e.clientX, y: e.clientY, t: Date.now(), held: false, timer: undefined as ReturnType<typeof setTimeout> | undefined };
    state.timer = setTimeout(() => {
      state.held = true;
      setPaused(true);
    }, HOLD_MS);
    pointer.current = state;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const state = pointer.current;
    pointer.current = null;
    if (!state) return;
    clearTimeout(state.timer);
    const dy = e.clientY - state.y;
    const dx = e.clientX - state.x;
    if (state.held) {
      setPaused(false);
      return;
    }
    if (dy > 90 && Math.abs(dy) > Math.abs(dx)) return onClose();
    if (Math.abs(dx) > 60) return go(dx < 0 ? 1 : -1);
    const width = (e.currentTarget as HTMLElement).clientWidth;
    go(e.clientX < width * 0.3 ? -1 : 1);
  };
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (!segment) return null;

  // Progress bars for the current group
  const key = groupKey(segment, autoplay);
  const groupIndexes = segments.map((s, i) => (groupKey(s, autoplay) === key ? i : -1)).filter((i) => i >= 0);
  const showBars = autoplay && segment.kind !== "end" && groupIndexes.length <= 40;
  const chapter = segment.kind === "end" ? undefined : segment.chapter;

  const handleDownload = async () => {
    if (segment.kind !== "media") return;
    setDownloading(true);
    await downloadMedia(segment.photo);
    setDownloading(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Rewind da festa"
      className="fixed inset-0 z-50 bg-black text-white select-none animate-fade-in"
    >
      <div
        className="absolute inset-0 touch-none"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          if (pointer.current) clearTimeout(pointer.current.timer);
          pointer.current = null;
          setPaused(false);
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Scene */}
        {segment.kind === "title" && <TitleScene key={index} segment={segment} cover={coverUrl(segment.chapter)} />}
        {segment.kind === "media" && segment.photo.mediaType === "photo" && (
          <PhotoScene key={segment.photo.id} photo={segment.photo} paused={paused || !autoplay} duration={PHOTO_MS} />
        )}
        <video
          ref={videoRef}
          playsInline
          onTimeUpdate={onVideoTime}
          onEnded={() => (autoplay ? go(1) : videoRef.current?.play().catch(() => {}))}
          onError={() => isVideo && autoplay && go(1)}
          className={`absolute inset-0 w-full h-full object-contain bg-black ${isVideo ? "" : "hidden"}`}
        />
        {segment.kind === "media" && <Caption photo={segment.photo} />}
        {segment.kind === "end" && <EndScene onReplay={() => jumpTo(0)} onSeeAll={onSeeAll} onClose={onClose} stop={stop} />}
      </div>

      {/* Top chrome */}
      <div className="absolute inset-x-0 top-0 pt-[max(env(safe-area-inset-top),0.75rem)] px-3 bg-gradient-to-b from-black/60 to-transparent pointer-events-none">
        {showBars && (
          <div className="flex gap-1">
            {groupIndexes.map((i) => (
              <div key={i} className="h-[3px] flex-1 rounded-full bg-white/30 overflow-hidden">
                <div
                  className="h-full bg-white rounded-full"
                  style={{ width: i < index ? "100%" : i === index ? `${progress * 100}%` : "0%" }}
                />
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 mt-2.5 pointer-events-auto">
          <div className="flex-1 min-w-0 text-sm font-semibold truncate">
            {chapter && (
              <>
                <span aria-hidden="true">{chapter.icon}</span> {chapter.name}
              </>
            )}
            {!autoplay && (
              <span className="ml-2 text-xs font-normal text-white/70">
                {index + 1} de {segments.length}
              </span>
            )}
          </div>
          {autoplay && segment.kind !== "end" && (
            <IconButton label={paused ? "Continuar" : "Pausar"} onClick={() => setPaused((p) => !p)} stop={stop}>
              {paused ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
            </IconButton>
          )}
          {isVideo && (
            <IconButton label={muted ? "Ligar o som" : "Tirar o som"} onClick={() => setMuted((m) => !m)} stop={stop}>
              {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </IconButton>
          )}
          {segment.kind === "media" && (
            <IconButton label="Baixar" onClick={handleDownload} stop={stop} disabled={downloading}>
              <Download className={`w-5 h-5 ${downloading ? "animate-pulse" : ""}`} />
            </IconButton>
          )}
          <IconButton label="Fechar" onClick={onClose} stop={stop}>
            <X className="w-6 h-6" />
          </IconButton>
        </div>
      </div>

      {/* Desktop arrows */}
      {segment.kind !== "end" && (
        <>
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="Anterior"
            className="hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 items-center justify-center disabled:opacity-30"
            disabled={index === 0}
          >
            <ChevronLeft className="w-7 h-7" />
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            aria-label="Próxima"
            className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 items-center justify-center disabled:opacity-30"
            disabled={!autoplay && index === segments.length - 1}
          >
            <ChevronRight className="w-7 h-7" />
          </button>
        </>
      )}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  stop,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  stop: (e: React.SyntheticEvent) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onPointerDown={stop}
      onPointerUp={stop}
      onClick={onClick}
      className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/15 active:scale-90 transition-transform"
    >
      {children}
    </button>
  );
}

function TitleScene({
  segment,
  cover,
}: {
  segment: Extract<StorySegment, { kind: "title" }>;
  cover?: string;
}) {
  const { chapter, chapterNumber } = segment;
  const count = chapter.photoIds.length;
  return (
    <div className="absolute inset-0 overflow-hidden">
      {cover && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cover} alt="" className="absolute inset-0 w-full h-full object-cover scale-110 blur-md opacity-60 animate-rewind-kenburns" />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/30 to-black/80" />
      <div className="relative h-full flex flex-col items-center justify-center text-center px-8">
        <span className="text-5xl animate-rewind-rise" aria-hidden="true">
          {chapter.icon}
        </span>
        <p className="mt-4 text-[11px] uppercase tracking-[0.35em] text-[#ebca90] animate-rewind-rise [animation-delay:120ms]">
          Capítulo {chapterNumber}
        </p>
        <h2 className="font-serif text-4xl sm:text-5xl font-semibold mt-2 animate-rewind-rise [animation-delay:220ms]">
          {chapter.name}
        </h2>
        {chapter.description && (
          <p className="mt-3 text-sm text-white/80 max-w-xs animate-rewind-rise [animation-delay:320ms]">{chapter.description}</p>
        )}
        <p className="mt-6 text-xs text-white/60 animate-rewind-rise [animation-delay:420ms]">
          {count} {count === 1 ? "registro" : "registros"}
        </p>
      </div>
    </div>
  );
}

function PhotoScene({ photo, paused, duration }: { photo: RewindPhoto; paused: boolean; duration: number }) {
  return (
    <div className="absolute inset-0 overflow-hidden">
      {/* Blurred copy fills the screen around photos that do not match its shape */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.url} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl opacity-50" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photo.url}
        alt={photo.guestName ? `Foto de ${photo.guestName}` : "Foto da festa"}
        className="absolute inset-0 w-full h-full object-contain animate-rewind-kenburns"
        style={{ animationDuration: `${duration + 1500}ms`, animationPlayState: paused ? "paused" : "running" }}
        draggable={false}
      />
    </div>
  );
}

function Caption({ photo }: { photo: RewindPhoto }) {
  const who = [photo.guestName, photo.tableIdentifier].filter(Boolean).join(" · ");
  if (!who && !photo.message && !photo.questTitle && !photo.likeCount) return null;
  return (
    <div className="absolute inset-x-0 bottom-0 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-24 px-5 bg-gradient-to-t from-black/80 via-black/40 to-transparent pointer-events-none">
      {photo.questTitle && (
        <span className="inline-block text-[11px] font-semibold bg-[#ebca90]/90 text-[#3f4633] px-2.5 py-0.5 rounded-full mb-2">
          🎯 {photo.questTitle}
        </span>
      )}
      {photo.message && (
        <p className="font-serif text-lg sm:text-xl leading-snug text-white drop-shadow animate-rewind-rise">
          &ldquo;{photo.message}&rdquo;
        </p>
      )}
      <div className="flex items-center justify-between gap-3 mt-2">
        <p className="text-sm text-white/85 truncate">{who && `— ${who}`}</p>
        {photo.likeCount > 0 && (
          <span className="shrink-0 flex items-center gap-1 text-sm text-white/90">
            <Heart className="w-4 h-4 fill-rose-500 text-rose-500" />
            {photo.likeCount}
          </span>
        )}
      </div>
    </div>
  );
}

function EndScene({
  onReplay,
  onSeeAll,
  onClose,
  stop,
}: {
  onReplay: () => void;
  onSeeAll?: () => void;
  onClose: () => void;
  stop: (e: React.SyntheticEvent) => void;
}) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-8 bg-gradient-to-b from-[#3f4633] to-black">
      <p className="text-[11px] uppercase tracking-[0.35em] text-[#ebca90] animate-rewind-rise">Fim</p>
      <h2 className="font-serif text-3xl sm:text-4xl font-semibold mt-3 animate-rewind-rise [animation-delay:120ms]">
        Obrigado por fazer parte
      </h2>
      <p className="mt-3 text-sm text-white/75 max-w-xs animate-rewind-rise [animation-delay:220ms]">
        Cada uma dessas fotos foi um presente. Com amor, Caio &amp; Sarah.
      </p>
      <div className="mt-8 flex flex-col gap-2 w-full max-w-xs animate-rewind-rise [animation-delay:320ms]" onPointerDown={stop} onPointerUp={stop}>
        {onSeeAll && (
          <button
            type="button"
            onClick={onSeeAll}
            className="w-full py-3 rounded-full bg-white text-[#3f4633] text-sm font-semibold active:scale-95 transition-transform"
          >
            Ver e baixar todas as fotos
          </button>
        )}
        <button
          type="button"
          onClick={onReplay}
          className="w-full py-3 rounded-full border border-white/30 text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-95 transition-transform"
        >
          <RotateCcw className="w-4 h-4" /> Assistir de novo
        </button>
        <button type="button" onClick={onClose} className="w-full py-2 text-sm text-white/70">
          Fechar
        </button>
      </div>
      <MadeByCredit tone="dark" className="absolute bottom-[max(env(safe-area-inset-bottom),1.5rem)]" />
    </div>
  );
}
