/**
 * IDA-476 — EINE VON HAND GELEGTE REIHENFOLGE: Inhalt eines Fachs (Vorlage, Soll einer Einheit)
 * und die Fächer eines Fachplans.
 *
 * Kein "use client", kein Icon-Import (Fallen 6 und 7): die Actions und ihre Tests lesen das.
 *
 * ⚠️ GESPEICHERT WIRD NUR EINE VOLLSTÄNDIGE LISTE. Wer die Reihenfolge eines Fachs schickt, schickt
 * jede Zeile darin genau einmal. Fehlt eine, weil sie inzwischen jemand anders angelegt hat, stünde
 * sie danach irgendwo dazwischen — dann lieber ablehnen und neu laden lassen.
 */
/** Der Satz, wenn die Folge eines Fachs an einer Einheit aus der Vorlage kommt. */
export const FOLGE_AUS_VORLAGE = "Die Reihenfolge in diesem Fach kommt aus der Vorlage.";

export const REIHENFOLGE_VERALTET = "Die Liste hat sich inzwischen geändert. Lade die Seite neu.";

/** Dieselben IDs, jede genau einmal. */
export function vollstaendigeReihenfolge(vorhanden: readonly string[], gewuenscht: readonly string[]): boolean {
  if (vorhanden.length !== gewuenscht.length) return false;
  const rest = new Set(vorhanden);
  for (const id of gewuenscht) {
    if (!rest.delete(id)) return false;
  }
  return rest.size === 0;
}

/** Die Sortierung einer neuen Zeile: hinter allen, die schon da sind. */
export function naechsteSortierung(sortierungen: readonly number[]): number {
  return sortierungen.length === 0 ? 1 : Math.max(...sortierungen) + 1;
}

/** Eine Zeile eine Stelle nach oben (-1) oder unten (+1); am Rand unverändert. */
export function verschiebe<T>(liste: readonly T[], index: number, richtung: -1 | 1): T[] {
  const ziel = index + richtung;
  if (index < 0 || index >= liste.length || ziel < 0 || ziel >= liste.length) return [...liste];
  const neu = [...liste];
  [neu[index], neu[ziel]] = [neu[ziel], neu[index]];
  return neu;
}
