import type { PlanTeil } from "../../_lib/halle/regeln";

/** Was sich rückgängig machen lässt. */
export interface Stand { teile: PlanTeil[]; name: string }
export interface Verlauf { jetzt: Stand; vorher: Stand[]; nachher: Stand[]; schluessel: string | null }
export type Schritt = { was: "setze"; stand: Stand; schluessel?: string } | { was: "zurueck" } | { was: "vor" };

const TIEFE = 100;
export const beginnVerlauf = (jetzt: Stand): Verlauf => ({ jetzt, vorher: [], nachher: [], schluessel: null });

/** Aufeinanderfolgende Schritte mit demselben `schluessel` (Tippen in einem Feld, Pfeiltasten) sind ein Schritt zurück. */
export function verlauf(v: Verlauf, s: Schritt): Verlauf {
  if (s.was === "zurueck") {
    const alt = v.vorher.at(-1);
    return alt ? { jetzt: alt, vorher: v.vorher.slice(0, -1), nachher: [v.jetzt, ...v.nachher], schluessel: null } : v;
  }
  if (s.was === "vor") {
    const neu = v.nachher[0];
    return neu ? { jetzt: neu, vorher: [...v.vorher, v.jetzt], nachher: v.nachher.slice(1), schluessel: null } : v;
  }
  const zusammen = s.schluessel !== undefined && s.schluessel === v.schluessel;
  return { jetzt: s.stand, vorher: zusammen ? v.vorher : [...v.vorher, v.jetzt].slice(-TIEFE), nachher: [], schluessel: s.schluessel ?? null };
}
