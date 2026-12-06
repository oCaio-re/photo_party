"use client";

import React, { useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Printer, QrCode } from "lucide-react";
import { MonogramLogo } from "./MonogramLogo";

export interface TableItem {
  id: string;
  identifier: string;
  qrCodeDataUrl: string | null;
  guestUrl?: string;
}

interface TableCardsPrinterProps {
  eventTitle: string;
  tables: TableItem[];
  genericQr?: string;
  genericUrl?: string;
}

const noopSubscribe = () => () => {};

export function TableCardsPrinter({
  eventTitle,
  tables,
}: TableCardsPrinterProps) {
  // The print copy of the cards lives in a portal straight under <body>, so the
  // print stylesheet can hide the rest of the admin UI and give each card its
  // own page. It stays mounted (off-screen) at all times so every QR image is
  // already decoded when the print dialog snapshots the page; mounting it just
  // before printing left only the first image rendered.
  const isClient = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
  const printRootRef = useRef<HTMLDivElement>(null);

  const handlePrint = async () => {
    const images = Array.from(printRootRef.current?.querySelectorAll("img") ?? []);
    await Promise.all(images.map((img) => img.decode().catch(() => undefined)));
    window.print();
  };

  return (
    <div>
      {/* Action header - hidden when printing */}
      <div className="no-print flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-4 sm:p-5 rounded-2xl border border-gray-100 shadow-xs mb-6">
        <div>
          <h4 className="text-base sm:text-lg font-bold text-gray-900">Cartões de Mesa para Impressão</h4>
          <p className="text-xs text-gray-500 mt-0.5">
            {tables.length} cartões gerados com QR code individual para cada mesa.
          </p>
        </div>
        <button
          onClick={handlePrint}
          className="w-full sm:w-auto flex items-center justify-center gap-2 bg-marsala-ink hover:bg-marsala-ink-hover text-white px-5 py-2.5 rounded-xl font-semibold text-xs shadow-xs transition-colors cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>Imprimir Cartões</span>
        </button>
      </div>

      {/* Grid of Printable Table Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
        {tables.map((table) => (
          <TableCard key={table.id} table={table} eventTitle={eventTitle} />
        ))}
      </div>

      {isClient &&
        createPortal(
          <div ref={printRootRef} className="print-root" aria-hidden="true">
            {tables.map((table) => (
              <div key={table.id} className="print-page">
                <TableCard table={table} eventTitle={eventTitle} printMode />
              </div>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
}

function TableCard({
  table,
  eventTitle,
  printMode = false,
}: {
  table: TableItem;
  eventTitle: string;
  printMode?: boolean;
}) {
  return (
    <div
      className={
        printMode
          ? "print-card bg-white border-2 border-[#cb7d87]/50 rounded-3xl text-center flex flex-col items-center justify-between relative overflow-hidden"
          : "bg-white border-2 border-[#cb7d87]/40 rounded-3xl p-5 sm:p-6 text-center flex flex-col items-center justify-between shadow-xs relative overflow-hidden aspect-[4/5] sm:aspect-auto w-full"
      }
    >
      {/* Subtle botanical decorative border corners */}
      <div className="absolute top-2 left-2 w-4 h-4 border-t-2 border-l-2 border-[#cb7d87]/60" />
      <div className="absolute top-2 right-2 w-4 h-4 border-t-2 border-r-2 border-[#cb7d87]/60" />
      <div className="absolute bottom-2 left-2 w-4 h-4 border-b-2 border-l-2 border-[#cb7d87]/60" />
      <div className="absolute bottom-2 right-2 w-4 h-4 border-b-2 border-r-2 border-[#cb7d87]/60" />

      <div className="flex flex-col items-center mt-2">
        <MonogramLogo size={printMode ? 72 : 46} color="#cb7d87" />
        <h3 className={`font-serif text-[#5a6248] mt-2 font-medium ${printMode ? "text-4xl" : "text-xl sm:text-2xl"}`}>
          {eventTitle}
        </h3>
        <div className={`inline-block bg-[#fbead6] ${printMode ? "mt-4 px-6 py-1.5" : "mt-2 px-4 py-1"} rounded-full border border-[#cb7d87]/30`}>
          <span className={`font-serif font-semibold text-[#832d3b] tracking-wide ${printMode ? "text-2xl" : "text-base sm:text-lg"}`}>
            {table.identifier}
          </span>
        </div>
      </div>

      {/* QR Code */}
      <div className="my-3 sm:my-4 p-2.5 sm:p-3 bg-white border border-[#cb7d87]/30 rounded-2xl shadow-xs flex flex-col items-center">
        {table.qrCodeDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={table.qrCodeDataUrl}
            alt={`QR Code para ${table.identifier}`}
            className={printMode ? "print-qr object-contain" : "w-36 h-36 sm:w-44 sm:h-44 object-contain"}
          />
        ) : (
          <div className="w-36 h-36 sm:w-44 sm:h-44 flex items-center justify-center bg-gray-50 text-gray-500">
            <QrCode className="w-12 h-12" />
          </div>
        )}
      </div>

      {!printMode && table.guestUrl && (
        <a
          href={table.guestUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="-mt-1 mb-2 max-w-full truncate text-[10px] text-gray-400 hover:text-marsala-ink underline underline-offset-2"
          title="Abrir o link deste QR Code"
        >
          {table.guestUrl.replace(/^https?:\/\//, "")}
        </a>
      )}

      {/* Instructions */}
      <div className="mb-2">
        <p className={`font-serif text-marsala-ink font-medium ${printMode ? "text-2xl" : "text-base"}`}>
          Aponte a câmera do seu celular
        </p>
        <p className={`text-[#5a6248] mx-auto ${printMode ? "text-base max-w-sm mt-1.5" : "text-[11px] max-w-xs mt-0.5"}`}>
          Envie fotos ao vivo, deixe uma dedicatória aos noivos e veja a galeria da festa!
        </p>
      </div>
    </div>
  );
}
