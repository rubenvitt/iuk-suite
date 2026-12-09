/*
 * DIE VERLORENE ANTWORT ÜBER DAS NEULADEN HINWEG. Blieb `stimmeAbgeben` ohne Antwort, liegt die Stimme vielleicht
 * schon in der Urne; ein späteres „schon benutzt“ oder „Wahl beendet“ ist dann kein Alarm (`Stimmzettel`,
 * `Wahlkabine`). Den Code selbst legt die Seite nirgends ab (`Wahlkabine`, IDA-465) — im sessionStorage steht nur
 * eine Marke aus 16 Bit seines SHA-256: sie erkennt denselben Code wieder, verrät von seinen 60 Bit aber nichts
 * Brauchbares. Eine zufällig gleiche Marke (1 : 65 536, nur im selben Tab) kostet höchstens den milderen Text.
 *
 * Kein `"use client"` (Falle 6); `window` nur in den Funktionen. Jeder Fehler (kein Speicher, kein `crypto.subtle`)
 * heißt „keine Marke“ — dann bleibt es beim Stand vor IDA-469.
 */
const SCHLUESSEL = "abstimmen:ohne-antwort";

/** Getippt oder kanonisch → dieselben Zeichen (wie `normalisiereWahlcode`, ohne Prüfung des Alphabets). */
function zeichen(code: string): string {
  return code.replace(/[\s-]/g, "").toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
}

async function marke(code: string): Promise<string> {
  const daten = new TextEncoder().encode(`abstimmen-ohne-antwort:${zeichen(code)}`);
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", daten));
  return ((hash[0] << 8) | hash[1]).toString(16).padStart(4, "0");
}

export async function merkeOhneAntwort(code: string): Promise<void> {
  try {
    window.sessionStorage.setItem(SCHLUESSEL, await marke(code));
  } catch {
    // Ohne Speicher keine Marke.
  }
}

export function vergissOhneAntwort(): void {
  try {
    window.sessionStorage.removeItem(SCHLUESSEL);
  } catch {
    // dito
  }
}

export async function warOhneAntwort(code: string): Promise<boolean> {
  try {
    const gemerkt = window.sessionStorage.getItem(SCHLUESSEL);
    return gemerkt !== null && gemerkt === (await marke(code));
  } catch {
    return false;
  }
}
