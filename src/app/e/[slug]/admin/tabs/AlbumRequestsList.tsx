"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Loader2, Mail } from "lucide-react";

interface AlbumRequestRow {
  email: string;
  guestName: string | null;
  createdAt: string;
}

/** Guests who asked (via "Baixar fotos") to receive the photos by email after the party. */
export function AlbumRequestsList({ slug, hostKey }: { slug: string; hostKey: string }) {
  const [rows, setRows] = useState<AlbumRequestRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let isMounted = true;
    fetch(`/api/events/${slug}/album-requests?key=${hostKey}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Falha ao carregar os e-mails"))))
      .then((data: { requests: AlbumRequestRow[] }) => {
        if (isMounted) setRows(data.requests);
      })
      .catch((err: unknown) => {
        if (isMounted) setError(err instanceof Error ? err.message : "Erro desconhecido");
      });
    return () => {
      isMounted = false;
    };
  }, [slug, hostKey]);

  const copyAll = async () => {
    if (!rows?.length) return;
    await navigator.clipboard.writeText(rows.map((r) => r.email).join(", "));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="bg-white border border-gray-100 rounded-3xl p-5 sm:p-8 max-w-xl mx-auto shadow-sm mt-6 text-left">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold tracking-tight text-gray-900 flex items-center gap-2">
            <Mail className="w-5 h-5 text-marsala-ink" />
            Convidados que querem as fotos
          </h3>
          <p className="text-xs text-gray-500 mt-1 leading-relaxed">
            E-mails deixados no botão <strong>Baixar fotos</strong>. Depois da festa, copie todos e cole no
            campo <strong>Cco</strong> do e-mail com o link das fotos.
          </p>
        </div>
        {rows && rows.length > 0 && (
          <button
            type="button"
            onClick={copyAll}
            className="shrink-0 inline-flex items-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-[#832d3b] px-3 py-2 rounded-full text-xs font-semibold"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Copiados" : `Copiar ${rows.length}`}
          </button>
        )}
      </div>

      {error && <p className="text-xs text-red-600 bg-red-50 p-2.5 rounded-xl mt-4">{error}</p>}
      {!rows && !error && (
        <div className="flex justify-center text-gray-500 mt-4">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      )}
      {rows && rows.length === 0 && <p className="text-xs text-gray-500 mt-4">Nenhum e-mail ainda.</p>}
      {rows && rows.length > 0 && (
        <ul className="mt-4 divide-y divide-gray-100 max-h-80 overflow-y-auto">
          {rows.map((r) => (
            <li key={r.email} className="py-2 flex items-center justify-between gap-3 text-sm">
              <span className="text-gray-900 break-all">{r.email}</span>
              {r.guestName && <span className="text-xs text-gray-500 shrink-0">{r.guestName}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
