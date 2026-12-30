"use client";

import { useEffect } from "react";
import { TAFEL_PFAD } from "../../_lib/halle/kopie";

/** Meldet den Service Worker an, der die letzte Tafel für einen Neustart ohne App vorhält (`_lib/halle/swQuelle.ts`). */
export function HallenMerker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register(`${TAFEL_PFAD}/sw.js`, { scope: TAFEL_PFAD, updateViaCache: "none" })
      .catch((fehler) => console.error("[hallentafel] Service Worker nicht angemeldet:", fehler));
  }, []);
  return null;
}
