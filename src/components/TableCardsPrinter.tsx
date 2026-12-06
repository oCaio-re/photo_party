"use client";

import React, { useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { TableCardArt } from "./table-card/TableCardArt";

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
            {tables.length} {tables.length === 1 ? "cartão" : "cartões"} em tamanho A5 (14,8 × 21 cm), um por folha A4, com
            o QR Code individual de cada mesa.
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
      {/* Scaled-down previews of the exact printed card */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-5 sm:gap-6">
        {tables.map((table) => (
          <div key={table.id} className="flex flex-col items-center gap-2">
            <div className="rounded-lg shadow-md ring-1 ring-black/5 overflow-hidden" style={{ zoom: 0.45 }}>
              <TableCardArt eventTitle={eventTitle} tableName={table.identifier} qrCodeDataUrl={table.qrCodeDataUrl} />
            </div>
            {table.guestUrl && (
              <a
                href={table.guestUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="max-w-full truncate text-[10px] text-gray-400 hover:text-marsala-ink underline underline-offset-2"
                title="Abrir o link deste QR Code"
              >
                {table.guestUrl.replace(/^https?:\/\//, "")}
              </a>
            )}
          </div>
        ))}
      </div>

      {isClient &&
        createPortal(
          <div ref={printRootRef} className="print-root" aria-hidden="true">
            {tables.map((table) => (
              <div key={table.id} className="print-page">
                <TableCardArt eventTitle={eventTitle} tableName={table.identifier} qrCodeDataUrl={table.qrCodeDataUrl} />
              </div>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
}
