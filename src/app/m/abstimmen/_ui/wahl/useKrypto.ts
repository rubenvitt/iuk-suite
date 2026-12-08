"use client";

import { useSyncExternalStore } from "react";
import { kryptoVerfuegbar } from "../../_lib/wahl/oberflaeche";

const nieAenderung = () => () => {};

/**
 * Ob WebCrypto im Browser verfügbar ist — gelesen beim Einhängen, nicht erst beim Klick. Der Server nimmt
 * „verfügbar“ an, damit das Server-HTML keinen Hinweis zeigt, der nach der Hydration verschwindet.
 */
export function useKryptoVerfuegbar(): boolean {
  return useSyncExternalStore(nieAenderung, kryptoVerfuegbar, () => true);
}
