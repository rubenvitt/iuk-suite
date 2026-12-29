/**
 * NOTBREMSE FÜR MELDUNGEN ÜBER DEN MELDELINK (IDA-490, Etappe 3), Vorbild `wartung/_lib/bremse.ts`: nicht nach IP
 * (hinter dem Tunnel kommen alle von derselben Adresse), sondern je Fahrzeug und insgesamt. Prozessspeicher, nach
 * einem Neustart leer.
 */
import { RateLimiter } from "@/core/ratelimit";

const jeFahrzeug = new RateLimiter({ windowMs: 10 * 60_000, max: 5 });
const insgesamt = new RateLimiter({ windowMs: 60 * 60_000, max: 60 });

/** Bucht eine Meldung über den Meldelink; `false` heißt: gerade nicht annehmen. */
export function linkMeldungErlaubt(stammId: string): boolean {
  if (jeFahrzeug.istGesperrt(stammId) || insgesamt.istGesperrt("alle")) return false;
  return jeFahrzeug.check(stammId) && insgesamt.check("alle");
}
