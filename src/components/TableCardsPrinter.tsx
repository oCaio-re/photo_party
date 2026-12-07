"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import { Check, ChevronDown, Printer } from "lucide-react";
import { TABLE_CARD_MM, TableCardArt } from "./table-card/TableCardArt";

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

// A4 sheet and the card's native size, in mm
const SHEET = { short: 210, long: 297 };
const CARD = { w: TABLE_CARD_MM.width, h: TABLE_CARD_MM.height };
// Kept clear of the edges: home inkjets (e.g. Epson L395) can't print the outer ~3mm
const SHEET_MARGIN = 4;

const PER_SHEET_OPTIONS = [1, 2, 3, 4] as const;
type PerSheet = (typeof PER_SHEET_OPTIONS)[number];

interface SheetLayout {
  orientation: "portrait" | "landscape";
  cols: number;
  rows: number;
  scale: number;
  sheetW: number;
  sheetH: number;
}

/**
 * Picks the sheet orientation and grid that fit `perSheet` cards as large as possible
 * (never larger than their native size, so they keep fitting the acrylic stand).
 */
function computeLayout(perSheet: number): SheetLayout {
  let best: SheetLayout | null = null;
  for (const orientation of ["portrait", "landscape"] as const) {
    const sheetW = orientation === "portrait" ? SHEET.short : SHEET.long;
    const sheetH = orientation === "portrait" ? SHEET.long : SHEET.short;
    for (let cols = 1; cols <= perSheet; cols++) {
      if (perSheet % cols !== 0) continue;
      const rows = perSheet / cols;
      const scale = Math.min(
        1,
        (sheetW - 2 * SHEET_MARGIN) / (cols * CARD.w),
        (sheetH - 2 * SHEET_MARGIN) / (rows * CARD.h)
      );
      if (!best || scale > best.scale + 1e-6) best = { orientation, cols, rows, scale, sheetW, sheetH };
    }
  }
  return best!;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const cm = (mm: number) => (mm / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

const noopSubscribe = () => () => {};

export function TableCardsPrinter({
  eventTitle,
  tables,
}: TableCardsPrinterProps) {
  // The print copy of the cards lives in a portal straight under <body>, so the
  // print stylesheet can hide the rest of the admin UI and lay the cards out on
  // their own sheets. It stays mounted (off-screen) at all times so every QR image
  // is already decoded when the print dialog snapshots the page; mounting it just
  // before printing left only the first image rendered.
  const isClient = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
  const printRootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [perSheet, setPerSheet] = useState<PerSheet>(4);
  const [menuOpen, setMenuOpen] = useState(false);

  const layout = computeLayout(perSheet);
  const sheets = chunk(tables, perSheet);
  const sheetCount = sheets.length;

  // Close the layout menu on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const print = async (count: PerSheet) => {
    // Commit the chosen layout to the DOM before the print dialog snapshots it
    flushSync(() => {
      setPerSheet(count);
      setMenuOpen(false);
    });
    const images = Array.from(printRootRef.current?.querySelectorAll("img") ?? []);
    await Promise.all(images.map((img) => img.decode().catch(() => undefined)));
    window.print();
  };

  const describe = (count: number) => {
    const l = computeLayout(count);
    const size = l.scale < 0.999 ? `reduzido para ${cm(CARD.w * l.scale)} × ${cm(CARD.h * l.scale)} cm` : `${cm(CARD.w)} × ${cm(CARD.h)} cm (placa 10 × 15)`;
    return `Folha ${l.orientation === "portrait" ? "em pé" : "deitada"}, cartão de ${size}`;
  };

  return (
    <div>
      {/* Action header - hidden when printing */}
      <div className="no-print flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-4 sm:p-5 rounded-2xl border border-gray-100 shadow-xs mb-6">
        <div>
          <h4 className="text-base sm:text-lg font-bold text-gray-900">Cartões de Mesa para Impressão</h4>
          <p className="text-xs text-gray-500 mt-0.5">
            {tables.length} {tables.length === 1 ? "cartão" : "cartões"}, {perSheet} por folha A4 ({sheetCount}{" "}
            {sheetCount === 1 ? "folha" : "folhas"}). {describe(perSheet)}.
          </p>
        </div>

        {/* Split button: print with the current layout, or pick another from the menu */}
        <div ref={menuRef} className="relative w-full sm:w-auto">
          <div className="flex rounded-xl shadow-xs overflow-hidden">
            <button
              onClick={() => print(perSheet)}
              className="flex-1 flex items-center justify-center gap-2 bg-marsala-ink hover:bg-marsala-ink-hover text-white pl-5 pr-4 py-2.5 font-semibold text-xs transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir Cartões</span>
              <span className="font-normal opacity-75">· {perSheet} por folha</span>
            </button>
            <button
              onClick={() => setMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Escolher quantos cartões por folha"
              className="flex items-center bg-marsala-ink hover:bg-marsala-ink-hover text-white px-2.5 border-l border-white/20 transition-colors cursor-pointer"
            >
              <ChevronDown className={`w-4 h-4 transition-transform ${menuOpen ? "rotate-180" : ""}`} />
            </button>
          </div>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 z-20 mt-2 w-full sm:w-72 bg-white rounded-xl border border-gray-100 shadow-lg p-1.5"
            >
              <p className="px-3 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Cartões por folha A4
              </p>
              {PER_SHEET_OPTIONS.map((count) => (
                <button
                  key={count}
                  role="menuitem"
                  onClick={() => print(count)}
                  className="w-full flex items-start gap-3 px-3 py-2 rounded-lg text-left hover:bg-gray-50 cursor-pointer"
                >
                  <Check className={`w-4 h-4 mt-0.5 shrink-0 text-marsala-ink ${count === perSheet ? "" : "invisible"}`} />
                  <span>
                    <span className="block text-xs font-semibold text-gray-900">
                      {count} por folha
                    </span>
                    <span className="block text-[11px] text-gray-500">{describe(count)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Scaled-down previews of the exact printed card */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-5 sm:gap-6">
        {tables.map((table) => (
          <div key={table.id} className="flex flex-col items-center gap-2">
            <div className="rounded-lg shadow-md ring-1 ring-black/5 overflow-hidden" style={{ zoom: 0.68 }}>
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
            <style>{`@media print { @page { size: A4 ${layout.orientation}; margin: 0; } }`}</style>
            {sheets.map((sheet, i) => {
              // Cards sit edge to edge in a centered grid, at fixed positions so a partly
              // filled last sheet keeps the same cut lines
              const cw = CARD.w * layout.scale;
              const ch = CARD.h * layout.scale;
              const x0 = (layout.sheetW - layout.cols * cw) / 2;
              const y0 = (layout.sheetH - layout.rows * ch) / 2;
              const colsUsed = Math.min(sheet.length, layout.cols);
              const rowsUsed = Math.ceil(sheet.length / layout.cols);
              return (
                <div
                  key={i}
                  className="print-page"
                  style={{ position: "relative", width: `${layout.sheetW}mm`, height: `${layout.sheetH}mm` }}
                >
                  {sheet.map((table, k) => (
                    <div
                      key={table.id}
                      style={{
                        position: "absolute",
                        left: `${x0 + (k % layout.cols) * cw}mm`,
                        top: `${y0 + Math.floor(k / layout.cols) * ch}mm`,
                      }}
                    >
                      <div style={{ zoom: layout.scale }}>
                        <TableCardArt eventTitle={eventTitle} tableName={table.identifier} qrCodeDataUrl={table.qrCodeDataUrl} />
                      </div>
                    </div>
                  ))}

                  {/* Dotted cut lines running edge to edge along every card border */}
                  {Array.from({ length: colsUsed + 1 }, (_, c) => (
                    <div key={`v${c}`} className="cut-line" style={{ left: `${x0 + c * cw}mm`, top: 0, bottom: 0, borderLeft: "0.25mm dashed #8f8f8f" }} />
                  ))}
                  {Array.from({ length: rowsUsed + 1 }, (_, r) => (
                    <div key={`h${r}`} className="cut-line" style={{ top: `${y0 + r * ch}mm`, left: 0, right: 0, borderTop: "0.25mm dashed #8f8f8f" }} />
                  ))}
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}
