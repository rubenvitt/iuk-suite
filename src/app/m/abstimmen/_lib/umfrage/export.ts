/**
 * Die Tabelle einer Umfrage zum Herunterladen: eine Zeile je Antwort, eine Spalte je Frage, hinten der Tag.
 * Kein `"use client"` (Falle 6). Die Zeilen kommen in `mischeStabil`-Reihenfolge (Schlüssel = Antwort-ID),
 * nie in Eingangsreihenfolge — die Reihenfolge der Tabelle verrät sonst, wer wann geantwortet hat. Der
 * Kalendertag steht trotzdem je Zeile (Spec: nur der Tag, keine Uhrzeit).
 */
import { asc, eq } from "drizzle-orm";
import type { ExportSpalte } from "@/core/export";
import type { AbstimmenDb } from "../../_db/client";
import { umfrageAntworten } from "../../_db/schema";
import { mischeStabil } from "../mischen";
import type { Antwortwert } from "./antworten";
import type { Frage } from "./fragen";

export const UNBEKANNTE_OPTION = "(unbekannte Option)";

export type ExportAntwort = { id: string; tag: string; antworten: Record<string, Antwortwert> };

export function exportAntwortenVon(db: AbstimmenDb, umfrageId: string): ExportAntwort[] {
  const zeilen = db
    .select({ id: umfrageAntworten.id, tag: umfrageAntworten.tag, antworten: umfrageAntworten.antworten })
    .from(umfrageAntworten)
    .where(eq(umfrageAntworten.umfrageId, umfrageId))
    .orderBy(asc(umfrageAntworten.id))
    .all()
    .map((z) => ({ id: z.id, tag: z.tag, antworten: JSON.parse(z.antworten) as Record<string, Antwortwert> }));
  return mischeStabil(zeilen, (z) => z.id);
}

/** Der Wert einer Antwort als Zelle: Texte der Optionen, Mehrfachauswahl als „A; B“, Ja/Nein, Zahlen als Zahl. */
export function zelleFuer(frage: Frage, wert: Antwortwert | undefined): string | number | null {
  if (wert === undefined || wert === null) return null;
  // Nie die rohe Kennung: sie ist intern. Erreichbar nur, wenn eine Option nach der ersten Antwort wegfiele.
  const text = (id: string) => frage.optionen?.find((o) => o.id === id)?.text ?? UNBEKANNTE_OPTION;
  if (typeof wert === "string") return frage.art === "einfach" || frage.art === "liste" ? text(wert) : wert;
  if (typeof wert === "number") return wert;
  if (typeof wert === "boolean") return wert ? "Ja" : "Nein";
  if (Array.isArray(wert)) return wert.map(text).join("; ");
  return wert.sonstiges ? `Sonstiges: ${wert.sonstiges}` : "Sonstiges";
}

export function exportSpalten(fragen: Frage[]): ExportSpalte<ExportAntwort>[] {
  return [
    ...fragen
      .filter((f) => f.art !== "abschnitt")
      .map((f): ExportSpalte<ExportAntwort> => ({
        kopf: f.titel,
        breite: 28,
        wert: (z) => zelleFuer(f, Object.hasOwn(z.antworten, f.id) ? z.antworten[f.id] : undefined),
      })),
    { kopf: "Tag", breite: 12, wert: (z) => z.tag },
  ];
}
