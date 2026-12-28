"use client";

import { createContext, useContext } from "react";
import type { RahmenDaten } from "../_lib/rahmen";

export type FlyinReiter = "link" | "zugriff";

/** Was die Seiten im Rahmen erreichen: Daten der Seitenleiste, Suchpalette, Bereich-Flyin, neuer Bereich. */
export interface WikiKontext {
  daten: RahmenDaten;
  oeffnePalette: () => void;
  oeffneFlyin: (bereichId: string, reiter?: FlyinReiter) => void;
  neuerBereich: () => void;
}

export const Kontext = createContext<WikiKontext | null>(null);

export function useWiki(): WikiKontext {
  const k = useContext(Kontext);
  if (!k) throw new Error("useWiki außerhalb von WikiRahmen");
  return k;
}
