/**
 * NOTBREMSE FÜR MÄNGELMELDUNGEN ÜBER EINEN HELFERCODE (IDA-508), Vorbild `wartung/_lib/bremse.ts`: der Code hängt am
 * Regal oder an einer Karte, mehrere Leute teilen ihn, und jede Meldung legt Fotos ab und schickt eine Benachrichtigung.
 * Nicht nach IP (hinter dem Tunnel kommen alle von derselben Adresse), sondern je Karte und insgesamt. Prozessspeicher,
 * nach einem Neustart leer. Wer mit Konto meldet, ist namentlich bekannt und wird nicht gebremst.
 */
import { RateLimiter } from "@/core/ratelimit";

const jeKarte = new RateLimiter({ windowMs: 10 * 60_000, max: 10 });
const insgesamt = new RateLimiter({ windowMs: 60 * 60_000, max: 60 });

/** Bucht eine Meldung über einen Helfercode; `false` heißt: gerade nicht annehmen. */
export function kartenMeldungErlaubt(tokenId: string): boolean {
  if (jeKarte.istGesperrt(tokenId) || insgesamt.istGesperrt("alle")) return false;
  return jeKarte.check(tokenId) && insgesamt.check("alle");
}
