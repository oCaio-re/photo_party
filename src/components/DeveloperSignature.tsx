"use client";

import { useEffect } from "react";

let signed = false;

/** A hello in the browser console, for the curious who open the developer tools. */
export function DeveloperSignature() {
  useEffect(() => {
    if (signed) return;
    signed = true;
    console.log(
      "%cCaio & Sarah ♡%c\nEste app foi feito à mão pelo noivo, Caio Oliveira, para o nosso casamento.\nObrigado por celebrar com a gente!",
      "font: 600 20px Georgia, serif; color: #832d3b; padding: 4px 0",
      "font: 13px system-ui, sans-serif; color: #5a6248"
    );
  }, []);
  return null;
}
