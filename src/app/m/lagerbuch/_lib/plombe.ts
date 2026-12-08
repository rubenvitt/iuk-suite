/**
 * Plomben-Regeln ohne Datenbank (IDA-222). Kein "use client": Server und
 * Check-Insel lesen dieselben Funktionen — eine zweite Normalisierung im
 * Client liefe beim naechsten Griff auseinander, und dann meldete der Schirm
 * „passt", waehrend der Abschluss die Plombe oeffnet.
 */

/**
 * Vergleichsform einer Plombennummer: ohne Leerraum, Bindestriche, Punkte und
 * Schraegstriche, Grossbuchstaben. „12 345-6" und „123456" sind dieselbe
 * Plombe — wer abliest, soll nicht an der Schreibweise scheitern.
 */
export function plombenNummerNorm(nummer: string): string {
  return nummer.replace(/[\s.\-_/]/g, "").toUpperCase();
}

/**
 * Steht diese Plombe — hat sie also eine Nummer, gegen die der Kurzcheck abliest?
 *
 * IDA-457: EINE PLOMBE DECKT NICHTS AB. Bis dahin bezeugte sie ihr ganzes Fach
 * (`plombeDecktAb`): kein Stichprobenzug, solange sie stand. Ein verplombter
 * Behaelter liegt aber neben unverplombtem Material im selben Fach. Das Fach
 * sagt seitdem nur, WO sie sitzt; gezaehlt wird, als gaebe es sie nicht.
 */
export function plombeSteht(p: { aktiv: boolean; nummer: string | null }): boolean {
  return p.aktiv && p.nummer !== null;
}
