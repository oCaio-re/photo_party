"use client";

import React, { useState } from "react";
import { Check, Download, Loader2, Mail } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { guestHeaders, useGuestIdentity, useStoredValue, writeStoredValue } from "@/hooks/useGuestIdentity";

const REQUESTED_EMAIL_KEY = "photo_party_album_email";

interface AlbumRequestDialogProps {
  slug: string;
  onClose: () => void;
}

/**
 * "Baixar fotos": Guests leave an email to receive every photo of the party once it is over.
 * Single photos can already be saved from the gallery, which the dialog points out.
 */
export function AlbumRequestDialog({ slug, onClose }: AlbumRequestDialogProps) {
  const { guestName } = useGuestIdentity();
  const savedEmail = useStoredValue(REQUESTED_EMAIL_KEY);
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState("");

  const showForm = !savedEmail || editing;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("sending");
    setError("");
    try {
      const res = await fetch(`/api/events/${slug}/album-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...guestHeaders() },
        body: JSON.stringify({ email, guestName: name.trim() || guestName }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Não foi possível salvar. Tente de novo.");
      writeStoredValue(REQUESTED_EMAIL_KEY, data.email);
      setEditing(false);
      setStatus("idle");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar. Tente de novo.");
      setStatus("error");
    }
  };

  return (
    <Dialog
      onRequestClose={onClose}
      labelledBy="album-request-title"
      variant="sheet"
      className="bg-white p-6 sm:max-w-sm shadow-2xl border border-gray-100 text-left"
    >
      <div className="w-12 h-12 rounded-full bg-rose-50 flex items-center justify-center text-marsala-ink ring-4 ring-[#cb7d87]/15 mb-4">
        <Download className="w-6 h-6" />
      </div>
      <h2 id="album-request-title" className="text-lg font-bold text-gray-900">
        Receba todas as fotos da festa
      </h2>

      {showForm ? (
        <form onSubmit={handleSubmit}>
          <p id="album-request-hint" className="text-sm text-gray-600 mt-1">
            Depois do casamento, enviamos para o seu e-mail o link com todas as fotos e vídeos, para baixar
            em alta qualidade.
          </p>

          <label htmlFor="album-request-email" className="block text-xs font-semibold text-gray-700 mt-4">
            Seu e-mail
          </label>
          <input
            id="album-request-email"
            data-autofocus
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-describedby="album-request-hint"
            placeholder="voce@email.com"
            className="w-full px-4 py-2.5 mt-1 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:outline-none focus:border-[#cb7d87] text-base sm:text-sm text-gray-900 placeholder:text-gray-500"
          />

          {!guestName && (
            <>
              <label htmlFor="album-request-name" className="block text-xs font-semibold text-gray-700 mt-3">
                Seu nome <span className="font-normal text-gray-500">(opcional)</span>
              </label>
              <input
                id="album-request-name"
                type="text"
                autoComplete="name"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Tia Cláudia"
                className="w-full px-4 py-2.5 mt-1 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:outline-none focus:border-[#cb7d87] text-base sm:text-sm text-gray-900 placeholder:text-gray-500"
              />
            </>
          )}

          {error && (
            <p role="alert" className="text-xs text-red-700 bg-red-50 p-2.5 rounded-xl mt-3">
              {error}
            </p>
          )}

          <div className="flex items-center gap-2 mt-5">
            <button
              type="button"
              onClick={editing ? () => setEditing(false) : onClose}
              className="flex-1 py-2.5 rounded-full border border-gray-200 text-gray-600 text-xs font-semibold hover:bg-gray-50"
            >
              {editing ? "Voltar" : "Agora não"}
            </button>
            <button
              type="submit"
              disabled={status === "sending" || !email.trim()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-full bg-marsala-ink hover:bg-marsala-ink-hover text-white text-xs font-semibold disabled:opacity-50"
            >
              {status === "sending" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
              Quero receber
            </button>
          </div>
        </form>
      ) : (
        <div>
          <p className="text-sm text-gray-600 mt-1">
            Depois do casamento, enviamos o link com todas as fotos para:
          </p>
          <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-gray-900 bg-[#fbead6]/50 border border-[#cb7d87]/20 rounded-xl px-3 py-2.5 break-all">
            <Check className="w-4 h-4 text-[#5a6248] shrink-0" />
            {savedEmail}
          </p>
          <button
            type="button"
            onClick={() => {
              setEmail(savedEmail);
              setEditing(true);
            }}
            className="text-xs text-marsala-ink font-semibold mt-2 hover:underline"
          >
            Usar outro e-mail
          </button>
          <button
            type="button"
            data-autofocus
            onClick={onClose}
            className="w-full mt-5 py-2.5 rounded-full bg-marsala-ink hover:bg-marsala-ink-hover text-white text-xs font-semibold"
          >
            Fechar
          </button>
        </div>
      )}

      <p className="text-[11px] text-gray-500 mt-4 leading-relaxed">
        Quer uma foto agora? Toque nela na galeria e use <strong>Salvar no Celular</strong>.
      </p>
    </Dialog>
  );
}
