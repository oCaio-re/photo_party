"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, Download, Heart, Images, Play, Sparkles } from "lucide-react";
import { MonogramLogo } from "@/components/MonogramLogo";
import { MadeByCredit } from "@/components/MadeByCredit";
import { guestHeaders, useGuestIdentity } from "@/hooks/useGuestIdentity";
import type { RewindChapter, RewindData, RewindPhoto } from "@/lib/rewind";
import { RewindStories, type StorySegment } from "./RewindStories";

const WEDDING_DATE_LABEL = "11 · 12 · 2026";

interface RewindClientProps {
  slug: string;
  title: string;
  data: RewindData;
  isPreview: boolean;
}

type Viewer = { segments: StorySegment[]; startIndex: number; autoplay: boolean } | null;

export function RewindClient({ slug, title, data, isPreview }: RewindClientProps) {
  const byId = useMemo(() => new Map(data.photos.map((p) => [p.id, p])), [data.photos]);
  const [viewer, setViewer] = useState<Viewer>(null);
  const galleryRef = useRef<HTMLElement | null>(null);

  const coverUrl = useCallback((chapter: RewindChapter) => byId.get(chapter.coverId)?.url, [byId]);

  // The Stories reel: a title card per chapter, its highlights, and a closing card
  const storySegments = useMemo<StorySegment[]>(() => {
    const segments: StorySegment[] = [];
    data.chapters.forEach((chapter, i) => {
      segments.push({ kind: "title", chapter, chapterNumber: i + 1 });
      for (const id of chapter.highlightIds) {
        const photo = byId.get(id);
        if (photo) segments.push({ kind: "media", photo, chapter });
      }
    });
    segments.push({ kind: "end" });
    return segments;
  }, [data.chapters, byId]);

  const playStories = (chapterId?: string) => {
    const start = chapterId
      ? Math.max(0, storySegments.findIndex((s) => s.kind === "title" && s.chapter.id === chapterId))
      : 0;
    setViewer({ segments: storySegments, startIndex: start, autoplay: true });
  };

  const openPhotos = (ids: string[], startId: string) => {
    const segments: StorySegment[] = ids
      .map((id) => byId.get(id))
      .filter((p): p is RewindPhoto => Boolean(p))
      .map((photo) => ({ kind: "media", photo }));
    const startIndex = Math.max(0, ids.indexOf(startId));
    setViewer({ segments, startIndex, autoplay: false });
  };

  const seeAll = () => {
    setViewer(null);
    requestAnimationFrame(() => galleryRef.current?.scrollIntoView({ behavior: "smooth" }));
  };

  const hasPhotos = data.photos.length > 0;

  return (
    <div className="min-h-screen bg-[#fffaf5] text-[#353b2a]">
      {isPreview && (
        <div className="fixed top-0 inset-x-0 z-40 bg-[#3f4633] text-[#fbead6] text-[11px] text-center py-1.5 px-3">
          Prévia dos noivos: inclui as fotos ocultas. Os convidados veem só as aprovadas.
        </div>
      )}

      <Hero title={title} slug={slug} hasPhotos={hasPhotos} onPlay={() => playStories()} />

      {!hasPhotos ? (
        <section className="max-w-md mx-auto px-6 py-16 text-center">
          <Sparkles className="w-8 h-8 text-marsala-ink mx-auto" />
          <h2 className="font-serif text-2xl text-[#5a6248] mt-3">O Rewind fica pronto depois da festa</h2>
          <p className="text-sm text-sage-ink mt-2">
            Assim que as fotos dos convidados chegarem, elas aparecem aqui, contadas como um filme.
          </p>
          <Link
            href={`/e/${slug}`}
            className="inline-flex items-center gap-2 mt-6 px-5 py-2.5 rounded-full bg-marsala-ink text-white text-sm font-semibold"
          >
            <Images className="w-4 h-4" /> Ir para a galeria
          </Link>
        </section>
      ) : (
        <>
          <Stats stats={data.stats} />
          <Chapters chapters={data.chapters} coverUrl={coverUrl} onOpen={playStories} />
          <MyPhotos slug={slug} isPreview={isPreview} byId={byId} onOpen={openPhotos} />
          <TopLiked ids={data.topLikedIds} byId={byId} onOpen={openPhotos} />
          <Quests quests={data.quests} byId={byId} onOpen={openPhotos} />
          <TopTable topTable={data.topTable} />
          <Messages messages={data.messages} />
          <Gallery
            sectionRef={galleryRef}
            slug={slug}
            chapters={data.chapters}
            byId={byId}
            totalCount={data.photos.length}
            allIds={data.photos.map((p) => p.id)}
            onOpen={openPhotos}
          />
        </>
      )}

      <footer className="px-6 pt-10 pb-16 text-center border-t border-[#cb7d87]/20">
        <div className="flex justify-center mb-3">
          <MonogramLogo size={40} color="#5a6248" />
        </div>
        <p className="font-serif text-lg text-[#5a6248]">Com amor e gratidão,</p>
        <p className="font-serif text-2xl font-medium text-marsala-ink mt-1">{title}</p>
        <MadeByCredit className="mt-4" />
        <Link href={`/e/${slug}`} className="inline-flex items-center gap-1.5 text-xs text-sage-ink mt-6 hover:text-marsala-ink">
          <ArrowLeft className="w-3.5 h-3.5" /> Voltar para a galeria ao vivo
        </Link>
      </footer>

      {viewer && (
        <RewindStories
          key={`${viewer.autoplay}-${viewer.startIndex}-${viewer.segments.length}`}
          segments={viewer.segments}
          startIndex={viewer.startIndex}
          autoplay={viewer.autoplay}
          coverUrl={coverUrl}
          onClose={() => setViewer(null)}
          onSeeAll={seeAll}
        />
      )}
    </div>
  );
}

function SectionTitle({ kicker, title, children }: { kicker: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="px-5 sm:px-0 mb-4 flex items-end justify-between gap-3">
      <div>
        <p className="text-[11px] uppercase tracking-[0.25em] text-marsala-ink font-semibold">{kicker}</p>
        <h2 className="font-serif text-2xl sm:text-3xl text-[#3f4633] font-medium mt-1">{title}</h2>
      </div>
      {children}
    </div>
  );
}

function Hero({ title, slug, hasPhotos, onPlay }: { title: string; slug: string; hasPhotos: boolean; onPlay: () => void }) {
  return (
    <header className="relative h-[100svh] min-h-[560px] w-full overflow-hidden text-white">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/bg_photo_couple.jpg"
        alt="Caio & Sarah"
        className="absolute inset-0 w-full h-full object-cover object-[center_35%] animate-rewind-kenburns [animation-duration:14s]"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/20 to-black/75" />
      <Link
        href={`/e/${slug}`}
        className="absolute top-[max(env(safe-area-inset-top),1rem)] left-4 mt-6 inline-flex items-center gap-1.5 text-xs text-white/85 bg-black/30 backdrop-blur-md border border-white/20 rounded-full px-3 py-1.5"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Galeria
      </Link>
      <div className="relative h-full flex flex-col items-center justify-end text-center px-6 pb-20">
        <p className="text-[11px] uppercase tracking-[0.45em] text-[#ebca90] animate-rewind-rise">Rewind da festa</p>
        <h1 className="font-serif text-5xl sm:text-7xl font-semibold tracking-tight mt-3 animate-rewind-rise [animation-delay:150ms]">
          {title}
        </h1>
        <p className="mt-3 text-sm tracking-[0.3em] text-white/85 animate-rewind-rise [animation-delay:300ms]">{WEDDING_DATE_LABEL}</p>
        {hasPhotos && (
          <>
            <button
              type="button"
              onClick={onPlay}
              className="mt-8 inline-flex items-center gap-2.5 bg-white text-[#3f4633] pl-5 pr-6 py-3.5 rounded-full text-base font-semibold shadow-xl shadow-black/30 active:scale-95 transition-transform animate-rewind-rise [animation-delay:450ms]"
            >
              <span className="w-8 h-8 rounded-full bg-marsala-ink text-white flex items-center justify-center">
                <Play className="w-4 h-4 fill-white ml-0.5" />
              </span>
              Reviver a festa
            </button>
            <p className="mt-3 text-xs text-white/70 animate-rewind-rise [animation-delay:550ms]">Com som 🔊 · toque para avançar</p>
          </>
        )}
        <ChevronDown className="absolute bottom-5 w-5 h-5 text-white/70 animate-bounce" aria-hidden="true" />
      </div>
    </header>
  );
}

/** Counts up from zero the first time the number scrolls into view. */
function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      requestAnimationFrame(() => setShown(value));
      return;
    }
    let frame = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / 1400);
        setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);
  return <span ref={ref}>{shown.toLocaleString("pt-BR")}</span>;
}

function Stats({ stats }: { stats: RewindData["stats"] }) {
  const items = [
    { label: "fotos", value: stats.photos },
    { label: "vídeos", value: stats.videos },
    { label: "curtidas", value: stats.likes },
    { label: "comentários", value: stats.comments },
    { label: "celulares", value: stats.guests },
    { label: "mesas", value: stats.tables },
  ].filter((i) => i.value > 0);
  return (
    <section className="max-w-4xl mx-auto px-5 py-12 sm:py-16">
      <p className="text-center text-[11px] uppercase tracking-[0.25em] text-marsala-ink font-semibold">A noite em números</p>
      <div className="grid grid-cols-3 gap-y-8 gap-x-4 mt-8">
        {items.map((item) => (
          <div key={item.label} className="text-center">
            <p className="font-serif text-4xl sm:text-5xl font-semibold text-[#3f4633] tabular-nums">
              <CountUp value={item.value} />
            </p>
            <p className="text-xs text-sage-ink mt-1">{item.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Chapters({
  chapters,
  coverUrl,
  onOpen,
}: {
  chapters: RewindChapter[];
  coverUrl: (c: RewindChapter) => string | undefined;
  onOpen: (chapterId: string) => void;
}) {
  return (
    <section className="max-w-5xl mx-auto sm:px-6 pb-14">
      <SectionTitle kicker="Capítulos" title="A festa, momento a momento" />
      <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar px-5 sm:px-0 pb-2">
        {chapters.map((chapter, i) => (
          <button
            key={chapter.id}
            type="button"
            onClick={() => onOpen(chapter.id)}
            className="group relative shrink-0 snap-start w-[62vw] max-w-[240px] aspect-[3/4] rounded-3xl overflow-hidden text-left text-white shadow-md active:scale-[0.98] transition-transform"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={coverUrl(chapter)}
              alt=""
              loading="lazy"
              className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/20" />
            <span className="absolute top-3 left-3 text-[11px] font-semibold bg-black/35 backdrop-blur-md rounded-full px-2.5 py-1">
              {String(i + 1).padStart(2, "0")}
            </span>
            <span className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/90 text-marsala-ink flex items-center justify-center">
              <Play className="w-4 h-4 fill-current ml-0.5" />
            </span>
            <div className="absolute inset-x-0 bottom-0 p-4">
              <p className="text-2xl" aria-hidden="true">
                {chapter.icon}
              </p>
              <p className="font-serif text-xl font-semibold leading-tight mt-1">{chapter.name}</p>
              <p className="text-xs text-white/75 mt-1">{chapter.photoIds.length} registros</p>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

function Thumb({ photo, className = "" }: { photo: RewindPhoto; className?: string }) {
  return photo.mediaType === "video" ? (
    <>
      <video src={`${photo.url}#t=0.1`} muted playsInline preload="metadata" className={`w-full h-full object-cover ${className}`} />
      <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <span className="w-9 h-9 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
          <Play className="w-4 h-4 text-white fill-white ml-0.5" />
        </span>
      </span>
    </>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photo.url} alt={photo.guestName ? `Foto de ${photo.guestName}` : "Foto da festa"} loading="lazy" className={`w-full h-full object-cover ${className}`} />
  );
}

function MyPhotos({
  slug,
  isPreview,
  byId,
  onOpen,
}: {
  slug: string;
  isPreview: boolean;
  byId: Map<string, RewindPhoto>;
  onOpen: (ids: string[], startId: string) => void;
}) {
  const { guestName } = useGuestIdentity();
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const headers = guestHeaders();
    if (!headers["x-guest-session-id"]) return;
    fetch(`/api/events/${slug}/rewind/mine${isPreview ? "?preview=1" : ""}`, { headers })
      .then((res) => (res.ok ? res.json() : { ids: [] }))
      .then((data: { ids: string[] }) => setIds(data.ids.filter((id) => byId.has(id))))
      .catch(() => {});
  }, [slug, isPreview, byId]);

  if (ids.length === 0) return null;
  const firstName = guestName.split(" ")[0];
  return (
    <section className="max-w-5xl mx-auto sm:px-6 pb-14">
      <div className="mx-5 sm:mx-0 rounded-3xl bg-[#3f4633] text-[#fbead6] p-5 sm:p-7">
        <p className="text-[11px] uppercase tracking-[0.25em] text-[#ebca90] font-semibold">Suas fotos</p>
        <h2 className="font-serif text-2xl sm:text-3xl font-medium mt-1">
          {firstName ? `${firstName}, você` : "Você"} registrou {ids.length} {ids.length === 1 ? "momento" : "momentos"} 💛
        </h2>
        <p className="text-sm text-[#fbead6]/75 mt-1">Obrigado por cada clique. Eles agora fazem parte da nossa história.</p>
        <div className="flex gap-2 overflow-x-auto no-scrollbar mt-4 -mx-1 px-1">
          {ids.map((id) => {
            const photo = byId.get(id)!;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onOpen(ids, id)}
                className="relative shrink-0 w-24 h-32 rounded-2xl overflow-hidden bg-black/20"
              >
                <Thumb photo={photo} />
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function TopLiked({
  ids,
  byId,
  onOpen,
}: {
  ids: string[];
  byId: Map<string, RewindPhoto>;
  onOpen: (ids: string[], startId: string) => void;
}) {
  if (ids.length < 3) return null;
  return (
    <section className="max-w-5xl mx-auto sm:px-6 pb-14">
      <SectionTitle kicker="As mais amadas" title="Top curtidas da noite" />
      <div className="flex gap-3 overflow-x-auto snap-x no-scrollbar px-5 sm:px-0 pb-2">
        {ids.map((id, i) => {
          const photo = byId.get(id)!;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onOpen(ids, id)}
              className="relative shrink-0 snap-start w-40 sm:w-48 text-left"
            >
              <div className="relative aspect-[4/5] rounded-2xl overflow-hidden bg-[#fbead6]">
                <Thumb photo={photo} />
                <span className="absolute bottom-2 right-2 flex items-center gap-1 text-xs font-semibold text-white bg-black/45 backdrop-blur-sm rounded-full px-2 py-0.5">
                  <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" /> {photo.likeCount}
                </span>
              </div>
              <span className="absolute -top-3 -left-1 font-serif text-5xl font-bold text-marsala-ink/90 drop-shadow-[0_2px_0_#fffaf5]">
                {i + 1}
              </span>
              <p className="text-xs text-sage-ink mt-2 truncate">{photo.guestName || "Convidado"}</p>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Quests({
  quests,
  byId,
  onOpen,
}: {
  quests: RewindData["quests"];
  byId: Map<string, RewindPhoto>;
  onOpen: (ids: string[], startId: string) => void;
}) {
  if (quests.length === 0) return null;
  const ids = quests.map((q) => q.photoId);
  return (
    <section className="max-w-5xl mx-auto px-5 sm:px-6 pb-14">
      <SectionTitle kicker="Desafios cumpridos" title="Missão dada, foto registrada" />
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {quests.map((quest) => {
          const photo = byId.get(quest.photoId)!;
          return (
            <button
              key={quest.title}
              type="button"
              onClick={() => onOpen(ids, quest.photoId)}
              className="relative aspect-square rounded-2xl overflow-hidden text-left text-white"
            >
              <Thumb photo={photo} />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-3">
                <p className="text-lg" aria-hidden="true">
                  {quest.icon}
                </p>
                <p className="text-sm font-semibold leading-tight">{quest.title}</p>
                <p className="text-[11px] text-white/75">{quest.count} {quest.count === 1 ? "foto" : "fotos"}</p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function TopTable({ topTable }: { topTable: RewindData["topTable"] }) {
  if (!topTable || topTable.count < 3) return null;
  return (
    <section className="max-w-5xl mx-auto px-5 sm:px-6 pb-14">
      <div className="rounded-3xl bg-gradient-to-br from-[#cb7d87] to-[#a3525f] text-white p-6 sm:p-8 text-center">
        <p className="text-[11px] uppercase tracking-[0.25em] text-white/80 font-semibold">A mesa mais animada</p>
        <p className="font-serif text-4xl sm:text-5xl font-semibold mt-2">{topTable.identifier}</p>
        <p className="text-sm text-white/85 mt-2">
          {topTable.count} fotos e vídeos enviados. Obrigado pela energia! 🎉
        </p>
      </div>
    </section>
  );
}

function Messages({ messages }: { messages: RewindData["messages"] }) {
  const [showAll, setShowAll] = useState(false);
  if (messages.length === 0) return null;
  const shown = showAll ? messages : messages.slice(0, 12);
  return (
    <section className="max-w-5xl mx-auto px-5 sm:px-6 pb-14">
      <SectionTitle kicker="Recados da noite" title="O que vocês escreveram" />
      <div className="columns-2 sm:columns-3 gap-3 [column-fill:_balance]">
        {shown.map((m, i) => (
          <figure
            key={m.id}
            className={`break-inside-avoid mb-3 rounded-2xl p-4 border ${
              i % 3 === 0 ? "bg-[#fbead6]/60 border-[#ebca90]/40" : i % 3 === 1 ? "bg-white border-[#cb7d87]/20" : "bg-[#eef0e8] border-[#5a6248]/15"
            }`}
          >
            <blockquote className="text-sm text-[#3f4633] leading-snug">&ldquo;{m.message}&rdquo;</blockquote>
            <figcaption className="text-[11px] text-sage-ink mt-2">
              — {m.guestName}
              {m.tableIdentifier ? ` · ${m.tableIdentifier}` : ""}
            </figcaption>
          </figure>
        ))}
      </div>
      {messages.length > 12 && !showAll && (
        <button type="button" onClick={() => setShowAll(true)} className="mt-2 text-sm font-semibold text-marsala-ink">
          Ver todos os {messages.length} recados
        </button>
      )}
    </section>
  );
}

function Gallery({
  sectionRef,
  slug,
  chapters,
  byId,
  totalCount,
  allIds,
  onOpen,
}: {
  sectionRef: React.RefObject<HTMLElement | null>;
  slug: string;
  chapters: RewindChapter[];
  byId: Map<string, RewindPhoto>;
  totalCount: number;
  allIds: string[];
  onOpen: (ids: string[], startId: string) => void;
}) {
  const [filter, setFilter] = useState<string>("all");
  const [limit, setLimit] = useState(60);
  const ids = filter === "all" ? allIds : chapters.find((c) => c.id === filter)?.photoIds ?? [];

  return (
    <section ref={sectionRef} className="max-w-5xl mx-auto sm:px-6 pb-16 scroll-mt-4">
      <SectionTitle kicker="Todas as fotos" title="Veja e baixe tudo" />
      <div className="flex gap-2 overflow-x-auto no-scrollbar px-5 sm:px-0 pb-3">
        {[{ id: "all", label: `Todas · ${totalCount}` }, ...chapters.map((c) => ({ id: c.id, label: `${c.icon} ${c.name} · ${c.photoIds.length}` }))].map(
          (chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                setFilter(chip.id);
                setLimit(60);
              }}
              aria-pressed={filter === chip.id}
              className={`shrink-0 text-xs font-semibold px-3.5 py-2 rounded-full transition-colors ${
                filter === chip.id ? "bg-[#3f4633] text-white" : "bg-white border border-[#5a6248]/20 text-[#5a6248]"
              }`}
            >
              {chip.label}
            </button>
          )
        )}
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-0.5 sm:gap-2 sm:rounded-2xl overflow-hidden">
        {ids.slice(0, limit).map((id) => {
          const photo = byId.get(id);
          if (!photo) return null;
          return (
            <button key={id} type="button" onClick={() => onOpen(ids, id)} className="relative aspect-square bg-[#fbead6]/50 sm:rounded-xl overflow-hidden">
              <Thumb photo={photo} />
            </button>
          );
        })}
      </div>
      {ids.length > limit && (
        <div className="text-center mt-4">
          <button
            type="button"
            onClick={() => setLimit((l) => l + 90)}
            className="px-5 py-2.5 rounded-full border border-[#5a6248]/25 text-sm font-semibold text-[#5a6248]"
          >
            Ver mais ({ids.length - limit})
          </button>
        </div>
      )}

      <div className="mx-5 sm:mx-0 mt-10 rounded-3xl bg-white border border-[#cb7d87]/20 p-5 sm:p-7">
        <h3 className="font-serif text-xl text-[#3f4633] font-medium flex items-center gap-2">
          <Download className="w-5 h-5 text-marsala-ink" /> Baixar por capítulo
        </h3>
        <p className="text-xs text-sage-ink mt-1">
          Cada capítulo vem num arquivo .zip. No celular, prefira o Wi-Fi: os vídeos deixam os arquivos grandes. Para uma foto só,
          abra a foto e toque em baixar.
        </p>
        <div className="mt-4 divide-y divide-[#cb7d87]/15">
          {chapters.map((c) => (
            <a
              key={c.id}
              href={`/api/events/${slug}/rewind/zip?chapter=${c.id}`}
              download
              className="flex items-center justify-between gap-3 py-3 text-sm hover:text-marsala-ink"
            >
              <span>
                <span aria-hidden="true">{c.icon}</span> {c.name}
                <span className="text-xs text-sage-ink"> · {c.photoIds.length}</span>
              </span>
              <Download className="w-4 h-4 text-marsala-ink shrink-0" />
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
