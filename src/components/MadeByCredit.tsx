export const DEVELOPER_URL = "https://caioliveira.vercel.app/pt";

/** Plain-text credit, for files and places that cannot render the component. */
export const MADE_BY_TEXT = `App feito à mão pelo noivo, Caio Oliveira, para o nosso casamento. ♡\n${DEVELOPER_URL}`;

interface MadeByCreditProps {
  /** "light" for pale backgrounds, "dark" for photos and the big screen. */
  tone?: "light" | "dark";
  className?: string;
}

/** The developer's signature: Caio built this app for his own wedding. */
export function MadeByCredit({ tone = "light", className = "" }: MadeByCreditProps) {
  const color = tone === "dark" ? "text-white/60" : "text-gray-400";
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <p className={`text-[11px] italic tracking-wide ${color} ${className}`}>
      feito à mão pelo noivo <span className={tone === "dark" ? "text-[#ebca90]" : "text-[#cb7d87]"}>♡</span>{" "}
      <a
        href={DEVELOPER_URL}
        target="_blank"
        rel="noopener"
        // Inside the Rewind Stories a tap would otherwise also advance the reel
        onPointerDown={stop}
        onPointerUp={stop}
        className={`underline decoration-dotted underline-offset-2 ${
          tone === "dark" ? "hover:text-white" : "hover:text-marsala-ink"
        }`}
      >
        Caio
      </a>
    </p>
  );
}
