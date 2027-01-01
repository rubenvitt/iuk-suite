/**
 * Die Folge von Positionen: nach Fach, im Fach nach `sort`, dann `id`. Kein "use client", kein
 * Icon-Import (Fallen 6 und 7): reine Funktionen für Lesepfade, Check und Checkliste.
 */

import { fachFolge, laufwegFolge, type Lagen } from "./domain/laufweg";

/**
 * IDA-434: die Fachfolge ohne Lage — natürlich sortiert, also „Fach 2" vor „Fach 10".
 * Seit IDA-441 steht sie bei den Laufweg-Regeln und gilt für Fächer, die keine Lage haben.
 */
export { fachFolge };

type PositionsSchluessel = { id: string; fachLabel: string; sort: number };

/** Positionen in Fachfolge, im Fach nach `sort`, dann `id`. */
export function positionsFolge(a: PositionsSchluessel, b: PositionsSchluessel): number {
  return fachFolge(a.fachLabel, b.fachLabel) || a.sort - b.sort || a.id.localeCompare(b.id, "de");
}

/**
 * IDA-441: Positionen in LAUFWEG-Folge — Fächer nach Seite und Reihenfolge ihres Fachplans, die
 * ohne Lage dahinter in `fachFolge`; im Fach nach `sort`, dann `id`. Ohne Lagen ist das genau
 * `positionsFolge`.
 */
export function laufwegPositionsFolge(lagen: Lagen) {
  const fach = laufwegFolge(lagen);
  return (a: PositionsSchluessel, b: PositionsSchluessel): number =>
    fach(a.fachLabel, b.fachLabel) || a.sort - b.sort || a.id.localeCompare(b.id, "de");
}
