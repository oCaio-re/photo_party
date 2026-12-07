"use client";

import { useCallback, useEffect, useState } from "react";
import { HardDrive, RotateCw } from "lucide-react";

interface Usage {
  usedBytes: number;
  objectCount: number;
  freeTierBytes: number;
}

/** Cloudflare R2 price per GB-month above the free tier. */
const PRICE_PER_GB_MONTH = 0.015;
const REFRESH_MS = 2 * 60_000;

function formatBytes(bytes: number): string {
  const gb = bytes / 1000 ** 3;
  if (gb >= 1) return `${gb.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} GB`;
  return `${(bytes / 1000 ** 2).toLocaleString("pt-BR", { maximumFractionDigits: gb >= 0.1 ? 0 : 1 })} MB`;
}

async function fetchUsage(slug: string, hostKey: string): Promise<Usage> {
  const res = await fetch(`/api/events/${slug}/storage-usage`, { headers: { Authorization: `Bearer ${hostKey}` } });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

/** How much of the Cloudflare bucket the party uses, against the free 10 GB. */
export function StorageUsageBar({ slug, hostKey }: { slug: string; hostKey: string }) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  // State is only set once the request answers
  const load = useCallback(
    () =>
      fetchUsage(slug, hostKey).then(
        (next) => {
          setUsage(next);
          setFailed(false);
          setLoading(false);
        },
        () => {
          setFailed(true);
          setLoading(false);
        }
      ),
    [slug, hostKey]
  );

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const fraction = usage ? usage.usedBytes / usage.freeTierBytes : 0;
  const percent = Math.round(fraction * 100);
  const overBytes = usage ? Math.max(0, usage.usedBytes - usage.freeTierBytes) : 0;
  const tone = fraction >= 1 ? "bg-red-500" : fraction >= 0.8 ? "bg-amber-400" : "bg-emerald-500";

  return (
    <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs mb-5 sm:mb-6">
      <div className="flex items-center gap-2">
        <HardDrive className="w-4 h-4 text-marsala-ink shrink-0" aria-hidden="true" />
        <p className="text-sm font-semibold text-gray-900">Armazenamento das fotos e vídeos</p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            load();
          }}
          disabled={loading}
          aria-label="Atualizar uso do armazenamento"
          className="ml-auto p-1.5 rounded-lg text-gray-400 hover:text-marsala-ink hover:bg-rose-50 cursor-pointer disabled:cursor-default"
        >
          <RotateCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {failed && !usage ? (
        <p className="mt-2 text-xs text-gray-500">Não foi possível medir o armazenamento agora.</p>
      ) : (
        <>
          <div className="mt-3 flex items-baseline justify-between gap-3 text-xs">
            <span className="text-gray-700">
              {usage ? (
                <>
                  <span className="font-semibold text-gray-900">{formatBytes(usage.usedBytes)}</span> de{" "}
                  {formatBytes(usage.freeTierBytes)} grátis
                </>
              ) : (
                "Medindo…"
              )}
            </span>
            {usage && <span className="font-semibold text-gray-900 tabular-nums">{percent}%</span>}
          </div>
          <div
            className="mt-1.5 h-2.5 w-full rounded-full bg-gray-100 overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, percent)}
            aria-label="Uso do armazenamento gratuito"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-500 ${tone}`}
              style={{ width: `${usage ? Math.max(1, Math.min(100, fraction * 100)) : 0}%` }}
            />
          </div>
          {usage && (
            <p className="mt-2 text-[11px] text-gray-500">
              {usage.objectCount.toLocaleString("pt-BR")} arquivos (inclui as versões sem filtro)
              {overBytes > 0
                ? ` · ${formatBytes(overBytes)} acima do grátis, cerca de US$ ${(
                    (overBytes / 1000 ** 3) * PRICE_PER_GB_MONTH
                  ).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} por mês`
                : ` · acima de 10 GB custa cerca de US$ 0,015 por GB ao mês`}
            </p>
          )}
        </>
      )}
    </div>
  );
}
