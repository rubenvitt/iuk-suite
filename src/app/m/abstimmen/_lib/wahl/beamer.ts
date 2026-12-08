/**
 * Was der Beamer-Strom liefert (`beamer/[geheimnis]/stand/route.ts`) und der Beamer (Client) liest. Nur
 * Typen und Konstanten — kein `"use client"`, keine Serverabhängigkeit.
 */
import type { BeamerAnsicht } from "./abfragen";
import type { Ergebnis } from "./auszaehlung";
import type { Status } from "./zustand";

export type BeamerStand = {
  status: Status;
  abgegeben: number;
  ausgegeben: number;
  /** Nur bei `ausgezaehlt` vorhanden. */
  ergebnis?: Ergebnis;
};

/** Takt der Abfrage; bei verstecktem Dokument ruht sie (Brief Task 6). */
export const BEAMER_TAKT_MS = 3_000;

/** Stand aus der Beamer-Ansicht; `ergebnis` nur bei „Ausgezählt“ — sonst fehlt der Schlüssel ganz. */
export function beamerStand(a: Pick<BeamerAnsicht, "status" | "beteiligung" | "ergebnis">): BeamerStand {
  return {
    status: a.status,
    abgegeben: a.beteiligung.abgegeben,
    ausgegeben: a.beteiligung.ausgegeben,
    ...(a.status === "ausgezaehlt" && a.ergebnis ? { ergebnis: a.ergebnis } : {}),
  };
}
