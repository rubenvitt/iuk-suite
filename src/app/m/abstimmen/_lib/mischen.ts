/** FNV-1a (32 Bit). `Math.imul` hält die Multiplikation in Ganzzahl-Arithmetik. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Deterministische Durchmischung: sortiert nach FNV-1a-Hash des Schlüssels, bei
 * Hash-Kollision nach dem Schlüssel selbst. Gleiche Menge → gleiche Ausgabe,
 * unabhängig von der Eingangsreihenfolge (so verrät die Reihenfolge der
 * Freitexte nicht, wer wann geantwortet hat). Die Eingabe wird nicht mutiert.
 * Nachbau von `shuffleStable` aus dem Feedback-Modul.
 */
export function mischeStabil<T>(liste: T[], schluessel: (t: T) => string): T[] {
  return liste
    .map((item) => {
      const key = schluessel(item);
      return { item, key, h: fnv1a(key) };
    })
    .sort((a, b) => a.h - b.h || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((x) => x.item);
}
