/**
 * IDA-479 — Anzeige und Excel-Blatt der Verbrauchsliste. Kein "use client", kein Datenbankzugriff:
 * die Client-Insel liest es, und ein Test prüft es ohne DOM.
 */
import type { ExportSpalte } from "@/core/export";
import type { Packung } from "./packung";

export type VerbrauchAnzeige = {
  id: string;
  ortLabel: string;
  art: "einheit" | "regal";
  artikelName: string;
  einheit: string;
  packung: Packung | null;
  menge: number;
};

/** „12 Stk. (2 Btl. + 2)" — die Packung nur, wenn mindestens eine voll ist. */
export function mengeText(z: Pick<VerbrauchAnzeige, "menge" | "einheit" | "packung">): string {
  const grund = `${z.menge} ${z.einheit}`.trim();
  if (!z.packung || z.menge < z.packung.menge) return grund;
  const voll = Math.floor(z.menge / z.packung.menge);
  const rest = z.menge % z.packung.menge;
  return `${grund} (${voll} ${z.packung.einheit}${rest > 0 ? ` + ${rest}` : ""})`;
}

/** „Check" für die Fehlmenge an einer Einheit, „Entnahme" für das Lager. */
export function herkunftText(art: VerbrauchAnzeige["art"]): string {
  return art === "einheit" ? "Check" : "Entnahme";
}

export const VERBRAUCH_SPALTEN: readonly ExportSpalte<VerbrauchAnzeige>[] = [
  { kopf: "Ort", breite: 30, wert: (z) => z.ortLabel },
  { kopf: "Erfasst bei", breite: 12, wert: (z) => herkunftText(z.art) },
  { kopf: "Artikel", breite: 34, wert: (z) => z.artikelName },
  { kopf: "Menge", breite: 10, wert: (z) => z.menge },
  { kopf: "Einheit", breite: 10, wert: (z) => z.einheit },
  {
    kopf: "Packungen", breite: 14,
    wert: (z) => (z.packung ? Math.floor(z.menge / z.packung.menge) : null),
  },
  { kopf: "Packung", breite: 18, wert: (z) => (z.packung ? `${z.packung.einheit} zu ${z.packung.menge}` : null) },
];

export const VERBRAUCH_BLATTNAME = "Verbrauch";
export const VERBRAUCH_DATEINAME = "verbrauch";
export const VERBRAUCH_FEHLERTEXT =
  "Excel-Datei konnte nicht erzeugt werden – bitte erneut versuchen.";
