/**
 * IDA-441 — der Fahrzeugtyp je Stammfahrzeug, für den Fachplan-Vorschlag. Quelle ist die eine
 * Veröffentlichung der Fahrzeugverwaltung (`fahrzeuge/_lib/bereitstellung.ts`); ihre Datenbank liest
 * das Lagerbuch nie direkt.
 *
 * ⚠️ EIN VORSCHLAG DARF DIE SEITE NICHT KOSTEN: ist die Fahrzeugverwaltung nicht erreichbar, gibt es
 * eben keinen (leere Map), und die Einheit fällt auf ihren Namen zurück (`typFuerEinheit`).
 */
import { bereitgestellteFahrzeuge } from "@/app/m/fahrzeuge/_lib/bereitstellung";

export function stammTypen(): Map<string, string> {
  try {
    return new Map(bereitgestellteFahrzeuge().fahrzeuge.map((f) => [f.id, f.typ]));
  } catch {
    return new Map();
  }
}
