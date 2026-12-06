import React from "react";
import { Mea_Culpa, Lora } from "next/font/google";
import { Camera, Hand, Heart, QrCode, type LucideIcon } from "lucide-react";

// Matched to the wedding invitation: Mea Culpa for the names, Lora for everything else
const script = Mea_Culpa({ subsets: ["latin"], weight: "400", display: "swap" });
const serif = Lora({ subsets: ["latin"], weight: ["400", "500", "700"], style: ["normal", "italic"], display: "swap" });

// Watercolor peonies cut out of the invitation art (public/table-card), with the paper tint
// neutralized so their soft edges fade cleanly into the white card.
const CORNER_TOP = "/table-card/corner-peony.webp";
const CORNER_BOTTOM = "/table-card/corner-peony-sprig.webp";
const PAPER = "#ffffff";

const OLIVE = "#4f5132";
const ROSE = "#a65863";
const GOLD = "linear-gradient(135deg, #a8801f 0%, #e9cf7a 22%, #b8912b 45%, #f3e3a1 62%, #a67c1c 82%, #d9bb60 100%)";

function Step({ n, icon: Icon, label }: { n: number; icon: LucideIcon; label: string }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" }}>
      <div style={{ position: "relative" }}>
        <div
          style={{
            width: "11mm",
            height: "11mm",
            borderRadius: "999px",
            background: "#fbeef0",
            border: "0.3mm solid #e7c3c9",
            color: ROSE,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon style={{ width: "5.4mm", height: "5.4mm" }} strokeWidth={1.6} />
        </div>
        <div
          style={{
            position: "absolute",
            top: "-1mm",
            right: "-1.5mm",
            width: "4.6mm",
            height: "4.6mm",
            borderRadius: "999px",
            background: ROSE,
            color: "#fff",
            fontSize: "2.6mm",
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            lineHeight: 1,
          }}
        >
          {n}
        </div>
      </div>
      <p style={{ marginTop: "2mm", fontSize: "3.2mm", fontWeight: 700, color: OLIVE, lineHeight: 1.2 }}>{label}</p>
    </div>
  );
}

/**
 * Printable table card (A5, 148x210mm) in the style of the wedding invitation:
 * double gold frame on white paper, watercolor peonies in two corners, script names.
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
        width: "148mm",
        height: "210mm",
        background: PAPER,
        overflow: "hidden",
        color: OLIVE,
        WebkitPrintColorAdjust: "exact",
        printColorAdjust: "exact",
      }}
    >
      {/* Double gold frame */}
      <div style={{ position: "absolute", inset: "8mm", background: GOLD, padding: "0.7mm" }}>
        <div style={{ width: "100%", height: "100%", background: PAPER, padding: "1.2mm" }}>
          <div style={{ width: "100%", height: "100%", background: GOLD, padding: "0.35mm" }}>
            <div style={{ width: "100%", height: "100%", background: PAPER }} />
          </div>
        </div>
      </div>

      {/* Corner florals, inside the frame */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={CORNER_TOP} alt="" aria-hidden="true" style={{ position: "absolute", top: "11mm", left: "11mm", width: "34mm" }} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={CORNER_BOTTOM} alt="" aria-hidden="true" style={{ position: "absolute", bottom: "11mm", right: "11mm", width: "36mm" }} />

      {/* Short description, pinned to the bottom center */}
      <p
        style={{
          position: "absolute",
          bottom: "15mm",
          left: "50%",
          transform: "translateX(-50%)",
          width: "58mm",
          textAlign: "center",
          fontSize: "2.8mm",
          fontStyle: "italic",
          lineHeight: 1.45,
          color: "#6f7a5f",
          textWrap: "balance",
        }}
      >
        Compartilhe suas selfies e os momentos da festa de um jeito fácil, sem aplicativo e sem cadastro.
      </p>

      {/* Content */}
      <div
        style={{
          position: "absolute",
          inset: "16mm 18mm 30mm",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
        }}
      >
        <div className={script.className} style={{ fontSize: "12.5mm", lineHeight: 1, color: OLIVE, whiteSpace: "nowrap" }}>
          {/* Smaller ampersand, as on the invitation */}
          {eventTitle.split(/(&)/).map((part, i) =>
            part === "&" ? (
              <span key={i} style={{ fontSize: "0.55em", margin: "0 3.2mm 0 2.4mm", verticalAlign: "0.15em" }}>
                &amp;
              </span>
            ) : (
              <React.Fragment key={i}>{part.trim()}</React.Fragment>
            )
          )}
        </div>

        {/* Table name between hairlines, like the date row of the invitation */}
        <div style={{ display: "flex", alignItems: "center", gap: "3mm", width: "100%", marginTop: "5mm" }}>
          <div style={{ flex: 1, height: "0.3mm", background: "#e3c9cd" }} />
          <div style={{ fontSize: "5mm", letterSpacing: "1mm", color: ROSE, fontWeight: 500, textTransform: "uppercase", whiteSpace: "nowrap" }}>
            {tableName}
          </div>
          <div style={{ flex: 1, height: "0.3mm", background: "#e3c9cd" }} />
        </div>

        <p style={{ marginTop: "6mm", fontSize: "3mm", letterSpacing: "0.5mm", color: ROSE, fontWeight: 700, textTransform: "uppercase" }}>
          Compartilhe suas fotos com a gente
        </p>

        {/* QR code in a thin gold frame */}
        <div style={{ marginTop: "5mm", background: GOLD, padding: "0.5mm", borderRadius: "2.5mm" }}>
          <div style={{ background: "#fff", borderRadius: "2.1mm", padding: "2.5mm" }}>
            {qrCodeDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qrCodeDataUrl} alt={`QR Code da ${tableName}`} style={{ display: "block", width: "62mm", height: "62mm" }} />
            ) : (
              <div style={{ width: "62mm", height: "62mm", display: "flex", alignItems: "center", justifyContent: "center", color: "#bbb" }}>
                <QrCode style={{ width: "14mm", height: "14mm" }} />
              </div>
            )}
          </div>
        </div>

        {/* How it works: three short steps */}
        <div style={{ display: "flex", width: "100%", marginTop: "8mm" }}>
          <Step n={1} icon={Camera} label="Aponte a câmera" />
          <Step n={2} icon={Hand} label="Toque no link" />
          <Step n={3} icon={Heart} label="Envie suas fotos" />
        </div>
      </div>
    </div>
  );
}
