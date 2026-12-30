/**
 * NOTBREMSE FÜR MELDUNGEN OHNE ANMELDUNG (IDA-337, IDA-514). Einen Mangel darf jeder mit dem QR-Code melden; die
 * Bremse deckelt, was ein Einzelner damit anrichten kann.
 *
 * Nicht nach IP: hinter Tunnel und Host-Umschreibung kommen alle Anfragen an den Modul-Host mit derselben
 * Adresse an, eine Sperre träfe alle zugleich. Stattdessen je Gerät (der QR-Code nennt es) und insgesamt.
 * Prozessspeicher (`core/ratelimit`): nach einem Neustart leer, für eine Notbremse tragbar.
 *
 * Gezählt werden nur angenommene Meldungen an Geräte, die es gibt; die Route schlägt das Gerät vorher nach. Ist das
 * Gesamtbudget verbraucht, nimmt jedes Gerät noch zwei Meldungen je Stunde an (`core/gesamtbremse`).
 */
import { Gesamtbremse } from "@/core/gesamtbremse";
import { RateLimiter } from "@/core/ratelimit";

const jeGeraet = new RateLimiter({ windowMs: 10 * 60_000, max: 5 });
const insgesamt = new Gesamtbremse({ windowMs: 60 * 60_000, max: 60, anteil: 2 });
// Abgelehnte Meldungen zählen oben nicht; ein Foto kostet aber auch dann einen Virenscan, den sich alle Module teilen.
const fotosJeGeraet = new RateLimiter({ windowMs: 10 * 60_000, max: 20 });

/** Fragt nur: `true` heißt, gerade keine Meldung ohne Anmeldung zu diesem Gerät annehmen. */
export function meldungGesperrt(geraetId: string): boolean {
  return jeGeraet.istGesperrt(geraetId) || insgesamt.istGesperrt("alle", geraetId);
}

/** Bucht eine angenommene Meldung ohne Anmeldung. */
export function meldungGebucht(geraetId: string): void {
  jeGeraet.check(geraetId);
  insgesamt.buche("alle", geraetId);
}

/** Bucht den Versuch, ein Foto prüfen zu lassen, auch wenn es danach abgelehnt wird. */
export function fotoVersuchErlaubt(geraetId: string): boolean {
  return fotosJeGeraet.check(geraetId);
}
