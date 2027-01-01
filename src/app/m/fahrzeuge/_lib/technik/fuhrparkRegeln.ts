/**
 * DER FUHRPARKCHECK (IDA-490, Etappe 4) — Frist und eigene Prüfpunkte je Fahrzeug, rein, ohne Datenbank und ohne
 * Uhr. Kein `"use client"` (Falle 6).
 *
 * DIE FRIST IST EINE EIGENE und keine `pruefung`: der letzte Abschluss plus sechs Monate, vor dem ersten Check der
 * Termin von Hand. Sie zählt weder in den Gesamtstand der Akte noch in die Einsatzbereitschaft und steht nicht auf
 * der Hallentafel. Nur ein abgeschlossener Fuhrparkcheck setzt sie neu.
 */
import { z } from "zod";
import { SEITE_VERALTET } from "@/core/formular/fehler";
import { datum, GELB_TAGE, plusMonate, tageBis } from "../akte/regeln";
import { istTag } from "../akte/eingabe";
import type { Stufe } from "../akte/typen";
import type { VorlageKategorie } from "./typen";

export const FUHRPARK_MONATE = 6;

/** Ein eigener Prüfpunkt bzw. eine eigene Kategorie. `aktiv: false` = erscheint in neuen Checks nicht mehr. */
export interface ZusatzPunkt {
  schluessel: string;
  titel: string;
  aktiv: boolean;
}
export interface ZusatzKategorie extends ZusatzPunkt {
  punkte: ZusatzPunkt[];
}

export const ZUSATZ_KATEGORIEN_MAX = 12;
export const ZUSATZ_PUNKTE_MAX = 20;
export const ZUSATZ_TITEL_MAX = 80;

export interface FuhrparkStand {
  /** Kalendertag des letzten Abschlusses. */
  letzter: string | null;
  naechster: string | null;
  /** `offen` = noch kein Termin. */
  stufe: Stufe;
  text: string;
}

/** Der Stand aus dem Tag des letzten Abschlusses und dem Termin von Hand; ein Abschluss geht vor. */
export function fuhrparkStand(letzter: string | null, termin: string | null, heute: string): FuhrparkStand {
  const naechster = letzter ? plusMonate(letzter, FUHRPARK_MONATE) : termin;
  if (!naechster) return { letzter, naechster: null, stufe: "offen", text: "noch kein Termin" };
  const rest = tageBis(naechster, heute);
  if (rest < 0) return { letzter, naechster, stufe: "ueberfaellig", text: `überfällig seit ${datum(naechster)}` };
  if (rest === 0) return { letzter, naechster, stufe: "bald", text: "heute fällig" };
  if (rest <= GELB_TAGE) return { letzter, naechster, stufe: "bald", text: `fällig am ${datum(naechster)}` };
  return { letzter, naechster, stufe: "ok", text: `fällig am ${datum(naechster)}` };
}

/** Die aktiven eigenen Punkte in ihrer Reihenfolge, wie der Check sie braucht; leere Kategorien entfallen. */
export function zusatzVorlage(zusatz: readonly ZusatzKategorie[]): VorlageKategorie[] {
  return zusatz.filter((k) => k.aktiv).map((k) => ({
    schluessel: k.schluessel, titel: k.titel,
    punkte: k.punkte.filter((p) => p.aktiv).map((p) => ({ schluessel: p.schluessel, titel: p.titel, stufe: false })),
  })).filter((k) => k.punkte.length > 0);
}

/** Eigene Schlüssel tragen `x_`: so trifft keiner einen Schlüssel des Katalogs (`katalog.ts`). */
const schluessel = z.string().regex(/^x_[A-Za-z0-9_-]{1,48}$/, SEITE_VERALTET);
const titel = z.string({ error: "Bezeichnung fehlt." }).trim().min(1, "Bezeichnung fehlt.").max(ZUSATZ_TITEL_MAX, `Kürz die Bezeichnung auf höchstens ${ZUSATZ_TITEL_MAX} Zeichen.`);
const zusatzPunkt = z.object({ schluessel, titel, aktiv: z.boolean() });

export const zusatzEingabe = z.object({
  kategorien: z.array(zusatzPunkt.extend({
    punkte: z.array(zusatzPunkt).min(1, "Jede Kategorie braucht mindestens einen Prüfpunkt.").max(ZUSATZ_PUNKTE_MAX, `Eine Kategorie darf höchstens ${ZUSATZ_PUNKTE_MAX} Prüfpunkte haben.`),
  })).max(ZUSATZ_KATEGORIEN_MAX, `Mehr als ${ZUSATZ_KATEGORIEN_MAX} Kategorien sind nicht möglich.`),
}).refine((e) => {
  const alle = e.kategorien.flatMap((k) => [k.schluessel, ...k.punkte.map((p) => p.schluessel)]);
  return new Set(alle).size === alle.length;
}, "Ein Prüfpunkt steht doppelt.");

export const terminEingabe = z.object({
  termin: z.string({ error: "Termin fehlt." }).trim().min(1, "Termin fehlt.").refine(istTag, "Gib das Datum als Tag an, zum Beispiel 03.11.2026."),
});
