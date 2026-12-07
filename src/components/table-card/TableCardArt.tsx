import React from "react";
import { Mea_Culpa, Lora } from "next/font/google";
import { QrCode } from "lucide-react";

// Matched to the wedding invitation: Mea Culpa for the names, Lora for everything else
const script = Mea_Culpa({ subsets: ["latin"], weight: "400", display: "swap" });
const serif = Lora({ subsets: ["latin"], weight: ["400", "500", "600", "700"], style: ["normal", "italic"], display: "swap" });

/**
 * Card size in mm: a bit under 10x15cm so it slides into a 10x15 acrylic table stand.
 * 4 of them fit an A4 sheet at full size (2x2 within a 4mm printer margin).
 */
export const TABLE_CARD_MM = { width: 96, height: 144 };

// Watercolor peony cut out of the invitation art (public/table-card), with the paper tint
// neutralized so its soft edges fade cleanly into the white card.
const CORNER_PEONY = "/table-card/corner-peony.webp";
const PAPER = "#ffffff";

const OLIVE = "#4f5132";
const ROSE = "#a65863";
const GOLD = "linear-gradient(135deg, #a8801f 0%, #e9cf7a 22%, #b8912b 45%, #f3e3a1 62%, #a67c1c 82%, #d9bb60 100%)";

/**
 * Printable table card for a 10x15 acrylic stand, in the style of the wedding invitation:
 * double gold frame on white paper, a watercolor peony, script names. Few words in large
 * type so it reads from a seat at the table, and a big QR code.
 * Sized in mm so it prints exactly; the admin preview scales it down with CSS zoom.
 */
export function TableCardArt({
  eventTitle,
  tableName,
  qrCodeDataUrl,
}: {
  eventTitle: string;
  tableName: string;
  qrCodeDataUrl: string | null;
}) {
  return (
    <div
      className={serif.className}
      style={{
        position: "relative",
        width: `${TABLE_CARD_MM.width}mm`,
        height: `${TABLE_CARD_MM.height}mm`,
        background: PAPER,
        overflow: "hidden",
        color: OLIVE,
        WebkitPrintColorAdjust: "exact",
        printColorAdjust: "exact",
      }}
    >
      {/* Double gold frame */}
      <div style={{ position: "absolute", inset: "3.5mm", background: GOLD, padding: "0.6mm" }}>
        <div style={{ width: "100%", height: "100%", background: PAPER, padding: "0.9mm" }}>
          <div style={{ width: "100%", height: "100%", background: GOLD, padding: "0.3mm" }}>
            <div style={{ width: "100%", height: "100%", background: PAPER }} />
          </div>
        </div>
      </div>

      {/* Corner floral, inside the frame */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={CORNER_PEONY} alt="" aria-hidden="true" style={{ position: "absolute", top: "5.6mm", left: "5.6mm", width: "16.5mm" }} />

      {/* Content */}
      <div
        style={{
          position: "absolute",
          inset: "9mm 8mm 9.5mm",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          // Anchored to the bottom so the names clear the corner peony
          justifyContent: "flex-end",
          textAlign: "center",
        }}
      >
        <div className={script.className} style={{ fontSize: "10mm", lineHeight: 1.1, color: OLIVE, whiteSpace: "nowrap" }}>
          {/* Smaller ampersand, as on the invitation */}
          {eventTitle.split(/(&)/).map((part, i) =>
            part === "&" ? (
              <span key={i} style={{ fontSize: "0.55em", margin: "0 2.4mm 0 1.8mm", verticalAlign: "0.15em" }}>
                &amp;
              </span>
            ) : (
              <React.Fragment key={i}>{part.trim()}</React.Fragment>
            )
          )}
        </div>

        {/* Table name between hairlines, like the date row of the invitation */}
        <div style={{ display: "flex", alignItems: "center", gap: "2.5mm", width: "100%", marginTop: "3mm" }}>
          <div style={{ flex: 1, height: "0.3mm", background: "#e3c9cd" }} />
          <div style={{ fontSize: "6.6mm", lineHeight: 1, letterSpacing: "0.9mm", color: ROSE, fontWeight: 600, textTransform: "uppercase", whiteSpace: "nowrap" }}>
            {tableName}
          </div>
          <div style={{ flex: 1, height: "0.3mm", background: "#e3c9cd" }} />
        </div>

        <div style={{ marginTop: "6mm" }}>
          <p style={{ fontSize: "5.6mm", lineHeight: 1.15, fontWeight: 700, color: OLIVE }}>Compartilhe suas fotos!</p>
          <p style={{ marginTop: "1.6mm", fontSize: "3.5mm", lineHeight: 1.25, fontWeight: 600, letterSpacing: "0.25mm", color: ROSE, textTransform: "uppercase" }}>
            Aponte a câmera do celular
          </p>
        </div>

        {/* QR code in a thin gold frame */}
        <div style={{ marginTop: "4mm", background: GOLD, padding: "0.5mm", borderRadius: "2.5mm" }}>
          <div style={{ background: "#fff", borderRadius: "2.1mm", padding: "2.5mm" }}>
            {qrCodeDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qrCodeDataUrl} alt={`QR Code da ${tableName}`} style={{ display: "block", width: "66mm", height: "66mm" }} />
            ) : (
              <div style={{ width: "66mm", height: "66mm", display: "flex", alignItems: "center", justifyContent: "center", color: "#bbb" }}>
                <QrCode style={{ width: "14mm", height: "14mm" }} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
