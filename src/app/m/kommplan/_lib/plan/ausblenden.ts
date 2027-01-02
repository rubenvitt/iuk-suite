import { baueBaum, nachkommen } from "./baum";
import { ohneStellen } from "./operationen";
import type { PlanInhalt } from "./schema";

/** Mehr Kennungen nimmt die Druckauswahl nicht an (Länge der Adresse; so viele Stellen hat kein gültiger Plan). */
const MAX_AUSWAHL = 500;

/** Die Kennungen aus dem Abfrageparameter `aus` (mehrfach oder kommagetrennt), ohne Doppelte und ohne Unbekannte. */
export function leseAuswahl(roh: string | string[] | undefined, inhalt: PlanInhalt): string[] {
  const bekannt = new Set(inhalt.stellen.map((s) => s.id));
  const ids = (Array.isArray(roh) ? roh : roh === undefined ? [] : [roh]).flatMap((t) => t.split(","));
  return [...new Set(ids.map((i) => i.trim()).filter((i) => bekannt.has(i)))].slice(0, MAX_AUSWAHL);
}

/**
 * Der Plan für den Druck ohne die gewählten Stellen samt allem darunter (und ihren Seitenstellen). Der gespeicherte
 * Plan bleibt unberührt: es entsteht eine Kopie. Bliebe nichts übrig, gilt die Auswahl nicht — ein leeres Blatt
 * druckt niemand mit Absicht.
 */
export function blendeAus(inhalt: PlanInhalt, ausgeblendet: readonly string[]): PlanInhalt {
  if (ausgeblendet.length === 0) return inhalt;
  const baum = baueBaum(inhalt);
  const weg = new Set<string>();
  for (const id of ausgeblendet) {
    if (!baum.stelle(id)) continue;
    weg.add(id);
    for (const n of nachkommen(baum, id)) weg.add(n.id);
  }
  const bleibt = ohneStellen(inhalt, weg);
  return bleibt.stellen.length === 0 ? inhalt : bleibt;
}
