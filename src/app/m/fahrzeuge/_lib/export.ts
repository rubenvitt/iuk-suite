/**
 * DIE FAHRZEUGLISTE ALS EXCEL-MAPPE (IDA-488). Reine Hälfte: Akten + Kalendertag → Zeilen und Spalten. Die Route
 * `(verwaltung)/export.xlsx/route.ts` riegelt und liefert aus; Vitest prüft hier ohne Bibliothek und ohne Route.
 *
 * Die Spalten folgen der Liste, die bisher von Hand geführt wurde (Kennzeichen, Typ, Funkkenner, Modell, Sitze,
 * zGG, Leistung in PS und kW), dazu was die Akte sonst weiß und die nächsten Termine. Was die Akte nicht
 * kennt (Höchstgeschwindigkeit, Beschleunigung), fehlt bewusst — eine leere Spalte wäre eine Einladung, die
 * Mappe statt der Akte zu pflegen.
 *
 * Tage stehen als `JJJJ-MM-TT`-Text (Regel in `core/export/spalten.ts`: kein `Date`), so sortieren sie richtig.
 * Längen in Metern als Zahl, damit die Kalkulation rechnen kann.
 *
 * Kein `"use client"` (Falle 6): die Route liest die Spaltenliste als Wert.
 */
import { datierterDateiname, type ExportSpalte } from "@/core/export";
import { MOTORARTEN, type AkteDTO, type Auswertung, type PruefArt } from "./akte/typen";
import { auswerten } from "./akte/regeln";

export interface FahrzeugExportZeile {
  akte: AkteDTO;
  stand: Auswertung;
}

export const EXPORT_BLATT = "Fahrzeuge";

/** kW → PS, wie im Fahrzeugschein gerundet. */
export const alsPs = (kw: number): number => Math.round(kw * 1.35962);

const MOTOR_TEXT: Record<string, string> = Object.fromEntries(MOTORARTEN.map((m) => [m.wert, m.text]));
const meter = (cm: number | null): number | null => (cm == null ? null : cm / 100);

/** Der früheste Termin der Art; `null`, wenn keine Prüfung der Art einen Termin hat. */
export function naechsterTermin(stand: Auswertung, art: PruefArt): string | null {
  const tage = stand.pruefungen.filter((p) => p.pruefung.art === art && p.faelligAm).map((p) => p.faelligAm!);
  return tage.length ? tage.sort()[0] : null;
}

export const EXPORT_SPALTEN: readonly ExportSpalte<FahrzeugExportZeile>[] = [
  { kopf: "Funkrufname", breite: 28, wert: (z) => z.akte.fahrzeug.funkrufname },
  { kopf: "Funkkenner", breite: 12, wert: (z) => z.akte.fahrzeug.funkkenner },
  { kopf: "Kennzeichen", breite: 14, wert: (z) => z.akte.fahrzeug.kennzeichen },
  { kopf: "Typ", breite: 10, wert: (z) => z.akte.fahrzeug.typ },
  { kopf: "Art", breite: 10, wert: (z) => (z.akte.fahrzeug.art === "anhaenger" ? "Anhänger" : "Fahrzeug") },
  { kopf: "Standort", breite: 16, wert: (z) => z.akte.fahrzeug.standort },
  { kopf: "Status", breite: 13, wert: (z) => (z.akte.fahrzeug.aktiv ? "im Dienst" : "außer Dienst") },
  { kopf: "Modell", breite: 24, wert: (z) => z.akte.technik.modell },
  { kopf: "Baujahr", breite: 8, wert: (z) => z.akte.technik.baujahr },
  { kopf: "Sitze", breite: 7, wert: (z) => z.akte.technik.sitze },
  { kopf: "Stärke", breite: 8, wert: (z) => z.akte.technik.staerke?.join("/") ?? null },
  { kopf: "Tragen", breite: 7, wert: (z) => z.akte.technik.tragen },
  { kopf: "Antrieb", breite: 13, wert: (z) => (z.akte.technik.motorArt ? MOTOR_TEXT[z.akte.technik.motorArt] ?? z.akte.technik.motorArt : null) },
  { kopf: "Leistung kW", breite: 11, wert: (z) => z.akte.technik.leistungKw },
  { kopf: "Leistung PS", breite: 11, wert: (z) => (z.akte.technik.leistungKw == null ? null : alsPs(z.akte.technik.leistungKw)) },
  { kopf: "zGG kg", breite: 9, wert: (z) => z.akte.technik.zggKg },
  { kopf: "Leergewicht kg", breite: 14, wert: (z) => z.akte.technik.leerKg },
  { kopf: "Länge m", breite: 8, wert: (z) => meter(z.akte.technik.laengeCm) },
  { kopf: "Breite m", breite: 8, wert: (z) => meter(z.akte.technik.breiteCm) },
  { kopf: "Höhe m", breite: 8, wert: (z) => meter(z.akte.technik.hoeheCm) },
  { kopf: "Führerschein", breite: 12, wert: (z) => z.akte.technik.fuehrerschein },
  { kopf: "Besonderheiten", breite: 30, wert: (z) => z.akte.technik.besonderheiten.join(", ") },
  { kopf: "Kilometerstand", breite: 14, wert: (z) => z.akte.km },
  { kopf: "Kilometer abgelesen am", breite: 14, wert: (z) => z.akte.kmAm },
  { kopf: "Reifen drauf", breite: 12, wert: (z) => z.akte.aufgezogen },
  { kopf: "HU fällig", breite: 12, wert: (z) => naechsterTermin(z.stand, "HU") },
  { kopf: "UVV fällig", breite: 12, wert: (z) => naechsterTermin(z.stand, "UVV") },
  { kopf: "Service fällig", breite: 13, wert: (z) => naechsterTermin(z.stand, "Service") },
  { kopf: "Bemerkung", breite: 30, wert: (z) => z.akte.fahrzeug.bemerkung },
];

/** Akten (Reihenfolge der Fahrzeugliste) → Zeilen mit gerechnetem Stand. */
export function exportZeilen(akten: readonly AkteDTO[], heute: string): FahrzeugExportZeile[] {
  return akten.map((akte) => ({ akte, stand: auswerten(akte, heute) }));
}

export const exportDateiname = (jetzt: Date): string => datierterDateiname("fahrzeuge", jetzt);
