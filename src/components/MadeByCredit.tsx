/** Plain-text credit, for files and places that cannot render the component. */
export const MADE_BY_TEXT = "App feito à mão pelo noivo, Caio Oliveira, para o nosso casamento. ♡";

interface MadeByCreditProps {
  /** "light" for pale backgrounds, "dark" for photos and the big screen. */
  tone?: "light" | "dark";
  className?: string;
}

/** The developer's signature: Caio built this app for his own wedding. */
export function MadeByCredit({ tone = "light", className = "" }: MadeByCreditProps) {
  const color = tone === "dark" ? "text-white/60" : "text-gray-400";
  return (
    <p className={`text-[11px] italic tracking-wide ${color} ${className}`}>
      feito à mão pelo noivo <span className={tone === "dark" ? "text-[#ebca90]" : "text-[#cb7d87]"}>♡</span> Caio
    </p>
  );
}
