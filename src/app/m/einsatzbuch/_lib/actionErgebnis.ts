/**
 * Der gemeinsame Rückgabetyp aller Server Actions dieses Moduls.
 *
 * Warum Rückgabewert und nicht Wurf: Next ersetzt Fehlermeldungen aus Server
 * Actions im Produktionsbau durch einen generischen englischen Text — ein
 * geworfener deutscher Fehlersatz käme bei der Verwaltenden also nie an.
 *
 * Eigene Kopie statt Import aus `lagerbuch`: kein modulübergreifender Import
 * (Plan Stufe 2, Entscheidung 6).
 *
 * Keine `"use server"`-Direktive auf dieser Datei: dort wäre jeder Export eine
 * Action, und ein exportierter Typ ist dort ein Fehler, den erst die Laufzeit
 * meldet. Keine `"use client"`-Direktive: Server Actions lesen diese Datei.
 */
export type FeldFehler = Record<string, string>;

export type ActionErgebnis<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { wert: T }))
  | { ok: false; fehler: string; feldFehler?: FeldFehler };

/**
 * Der gemeinsame Nenner für Aufrufstellen, die eine Action nur ausführen und
 * ihren Fehlersatz anzeigen, den Nutzwert aber nicht brauchen.
 */
export type ActionAusgang =
  | { ok: true }
  | { ok: false; fehler: string; feldFehler?: FeldFehler };

/** Die Prüfung selbst steht für alle Module in `core/formular/fehler.ts` (IDA-537). */
export { pruefFehler, zodFehler } from "@/core/formular/fehler";

/** Nimmt die Markierung der geänderten Felder weg. */
export function ohneFeld(karte: FeldFehler, ...felder: string[]): FeldFehler {
  return Object.fromEntries(Object.entries(karte).filter(([k]) => !felder.includes(k)));
}
