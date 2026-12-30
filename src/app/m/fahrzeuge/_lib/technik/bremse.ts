/**
 * NOTBREMSEN FÜR MELDUNGEN OHNE KONTO (IDA-490, Etappe 3; IDA-508, IDA-514), Vorbild `wartung/_lib/bremse.ts`: nicht
 * nach IP (hinter dem Tunnel kommen alle von derselben Adresse), sondern je Fahrzeug, je Meldelink bzw. Karte und
 * insgesamt. Prozessspeicher, nach einem Neustart leer.
 *
 * Meldelink und Kartensitzung zählen getrennt: wer den einen Weg flutet, sperrt den anderen nicht. Die Kartensitzung
 * kommt über drei Routen (Melden, Check, Sperren); der Stand liegt auf `globalThis`, weil Next je Route Handler bündelt.
 *
 * KEIN LINK SPERRT EINEN ANDEREN (IDA-514): je Fahrzeug zählt jeder Link für sich, jeder hat sein eigenes Stundenbudget
 * unter dem gemeinsamen, und ist eines davon verbraucht, gehen je Link und Fahrzeug noch zwei Meldungen je Stunde durch
 * (`core/gesamtbremse`). Dasselbe gilt für die Karten am Gesamtbudget. Der Link steht mit seiner Kennung im Audit-Log
 * und lässt sich einzeln widerrufen. Über den Link zählen nur angenommene Meldungen.
 */
import { Gesamtbremse } from "@/core/gesamtbremse";
import { RateLimiter } from "@/core/ratelimit";
import type { TechnikSitzung } from "./sitzung";

const ZEHN_MINUTEN = 10 * 60_000;
const STUNDE = 60 * 60_000;
const ANTEIL = 2;
const neu = () => ({
  linkFahrzeug: new RateLimiter({ windowMs: ZEHN_MINUTEN, max: 5 }),
  linkStunde: new Gesamtbremse({ windowMs: STUNDE, max: 30, anteil: ANTEIL }),
  linkAlle: new Gesamtbremse({ windowMs: STUNDE, max: 60, anteil: ANTEIL }),
  linkFotos: new RateLimiter({ windowMs: ZEHN_MINUTEN, max: 30 }),
  sitzungFahrzeug: new RateLimiter({ windowMs: ZEHN_MINUTEN, max: 10 }),
  sitzungKarte: new RateLimiter({ windowMs: ZEHN_MINUTEN, max: 20 }),
  sitzungAlle: new Gesamtbremse({ windowMs: STUNDE, max: 100, anteil: ANTEIL }),
});
const SCHLUESSEL = Symbol.for("iuk.fahrzeuge.technik.bremse");
const bremsen = () => ((globalThis as typeof globalThis & { [SCHLUESSEL]?: ReturnType<typeof neu> })[SCHLUESSEL] ??= neu());

export const ZU_VIELE_MELDUNGEN = "Gerade kommen zu viele Meldungen an. Bitte in ein paar Minuten noch einmal senden.";

/** Eindeutig, auch wenn eine Beschriftung ein Trennzeichen enthält. */
const paar = (a: string, b: string) => JSON.stringify([a, b]);

/** Fragt nur: `true` heißt, über diesen Meldelink gerade keine Meldung zu diesem Fahrzeug annehmen. */
export function linkMeldungGesperrt(linkId: string, stammId: string): boolean {
  const b = bremsen();
  const k = paar(linkId, stammId);
  return b.linkFahrzeug.istGesperrt(k) || b.linkStunde.istGesperrt(linkId, k) || b.linkAlle.istGesperrt("alle", k);
}

/** Bucht eine angenommene Meldung über den Meldelink. */
export function linkMeldungGebucht(linkId: string, stammId: string): void {
  const b = bremsen();
  const k = paar(linkId, stammId);
  b.linkFahrzeug.check(k);
  b.linkStunde.buche(linkId, k);
  b.linkAlle.buche("alle", k);
}

/** Bucht den Versuch, Fotos prüfen zu lassen, auch wenn sie danach abgelehnt werden: jeder kostet Virenscans. */
export function linkFotosErlaubt(linkId: string): boolean {
  return bremsen().linkFotos.check(linkId);
}

/** Bucht eine Sendung mit der Sitzung aus dem Lagerbuch. Die Karte steht darin nur mit ihrer Beschriftung. */
export function sitzungsMeldungErlaubt(s: Pick<TechnikSitzung, "stammId" | "quelle">): boolean {
  const b = bremsen();
  const k = paar(s.quelle, s.stammId);
  // Erst fragen, dann buchen: eine Ablehnung an einer Stelle verbraucht nichts an den anderen.
  if (b.sitzungFahrzeug.istGesperrt(s.stammId) || b.sitzungKarte.istGesperrt(s.quelle) || b.sitzungAlle.istGesperrt("alle", k)) return false;
  b.sitzungAlle.buche("alle", k);
  return b.sitzungFahrzeug.check(s.stammId) && b.sitzungKarte.check(s.quelle);
}
