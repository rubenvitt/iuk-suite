/**
 * NOTBREMSEN FÜR MELDUNGEN OHNE KONTO (IDA-490, Etappe 3; IDA-508), Vorbild `wartung/_lib/bremse.ts`: nicht nach IP
 * (hinter dem Tunnel kommen alle von derselben Adresse), sondern je Fahrzeug, je Karte und insgesamt. Prozessspeicher,
 * nach einem Neustart leer.
 *
 * Meldelink und Kartensitzung zählen getrennt: wer den einen Weg flutet, sperrt den anderen nicht. Die Kartensitzung
 * kommt über drei Routen (Melden, Check, Sperren); der Stand liegt auf `globalThis`, weil Next je Route Handler bündelt.
 */
import { RateLimiter } from "@/core/ratelimit";
import type { TechnikSitzung } from "./sitzung";

const ZEHN_MINUTEN = 10 * 60_000;
const STUNDE = 60 * 60_000;
const neu = () => ({
  linkFahrzeug: new RateLimiter({ windowMs: ZEHN_MINUTEN, max: 5 }),
  linkAlle: new RateLimiter({ windowMs: STUNDE, max: 60 }),
  sitzungFahrzeug: new RateLimiter({ windowMs: ZEHN_MINUTEN, max: 10 }),
  sitzungKarte: new RateLimiter({ windowMs: ZEHN_MINUTEN, max: 20 }),
  sitzungAlle: new RateLimiter({ windowMs: STUNDE, max: 100 }),
});
const SCHLUESSEL = Symbol.for("iuk.fahrzeuge.technik.bremse");
const bremsen = () => ((globalThis as typeof globalThis & { [SCHLUESSEL]?: ReturnType<typeof neu> })[SCHLUESSEL] ??= neu());

export const ZU_VIELE_MELDUNGEN = "Gerade kommen zu viele Meldungen an. Bitte in ein paar Minuten noch einmal senden.";

/** Erst fragen, dann buchen: eine Ablehnung an einer Stelle verbraucht nichts an den anderen. */
function buche(...paare: [RateLimiter, string][]): boolean {
  if (paare.some(([b, k]) => b.istGesperrt(k))) return false;
  return paare.every(([b, k]) => b.check(k));
}

/** Bucht eine Meldung über den Meldelink; `false` heißt: gerade nicht annehmen. */
export function linkMeldungErlaubt(stammId: string): boolean {
  const b = bremsen();
  return buche([b.linkFahrzeug, stammId], [b.linkAlle, "alle"]);
}

/** Bucht eine Sendung mit der Sitzung aus dem Lagerbuch. Die Karte steht darin nur mit ihrer Beschriftung. */
export function sitzungsMeldungErlaubt(s: Pick<TechnikSitzung, "stammId" | "quelle">): boolean {
  const b = bremsen();
  return buche([b.sitzungFahrzeug, s.stammId], [b.sitzungKarte, s.quelle], [b.sitzungAlle, "alle"]);
}
