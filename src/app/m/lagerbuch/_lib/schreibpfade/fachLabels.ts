import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  bzGeraete, fachplaene, fahrzeugTemplates, geraete, lagerorte, o2Flaschen, plomben, sollPositionen, templatePositionen,
} from "../../_db/schema";
import { fachSchluessel } from "../domain/laufweg";
import type { Tx } from "./abbuchung";

/**
 * Zieht ein Fach-Label an allen Stellen nach, die auf die Einheiten des Plans zeigen. Verglichen
 * wird in der Form von `fachSchluessel` (lower/trim wie am Index), damit „g1“ und „G1“ dasselbe
 * Fach treffen. Gibt die betroffenen Einheiten zurück.
 *
 * DIE VORLAGEN-POSITIONEN ziehen mit, sonst schriebe der nächste Abgleich den alten Namen zurück.
 * Ausnahme ist der EIGENE Plan einer Einheit, deren Vorlage auch andere nutzen (IDA-538): dort
 * heißt das Fach nur an dieser Einheit anders, und ihre Zeilen gelten als Abweichung.
 */
export function labelsNachziehen(tx: Tx, planId: string, alt: string, neu: string): string[] {
  const einheiten = tx.select({ id: lagerorte.id, templateId: lagerorte.templateId }).from(lagerorte)
    .where(eq(lagerorte.fachplanId, planId)).all();
  const ids = einheiten.map((e) => e.id);
  const schluessel = fachSchluessel(alt);
  const trifft = (spalte: Parameters<typeof sql>[1]) => sql`lower(trim(${spalte})) = ${schluessel}`;

  const eigen = tx.select({ e: fachplaene.einheitId }).from(fachplaene).where(eq(fachplaene.id, planId)).get()?.e ?? null;
  const vorlagen = new Set(einheiten.flatMap((e) => (e.templateId ? [e.templateId] : [])));
  let abweichend = false;
  if (eigen !== null) {
    for (const t of [...vorlagen]) {
      const nutzer = tx.select({ id: lagerorte.id }).from(lagerorte).where(eq(lagerorte.templateId, t)).all();
      if (nutzer.some((n) => !ids.includes(n.id))) {
        vorlagen.delete(t);
        abweichend = true;
      }
    }
  }
  for (const t of tx.select({ id: fahrzeugTemplates.id }).from(fahrzeugTemplates).where(eq(fahrzeugTemplates.fachplanId, planId)).all()) {
    vorlagen.add(t.id);
  }

  if (ids.length > 0) {
    tx.update(sollPositionen).set({ fachLabel: neu })
      .where(and(inArray(sollPositionen.fahrzeugId, ids), trifft(sollPositionen.fachLabel))).run();
    if (abweichend) {
      tx.update(sollPositionen).set({ ueberschrieben: true })
        .where(and(inArray(sollPositionen.fahrzeugId, ids), eq(sollPositionen.fachLabel, neu), isNotNull(sollPositionen.templatePositionId))).run();
    }
    tx.update(plomben).set({ fachLabel: neu })
      .where(and(inArray(plomben.lagerortId, ids), isNotNull(plomben.fachLabel), trifft(plomben.fachLabel))).run();
    tx.update(bzGeraete).set({ fachLabel: neu })
      .where(and(inArray(bzGeraete.lagerortId, ids), isNotNull(bzGeraete.fachLabel), trifft(bzGeraete.fachLabel))).run();
    tx.update(geraete).set({ fachLabel: neu })
      .where(and(inArray(geraete.lagerortId, ids), isNotNull(geraete.fachLabel), trifft(geraete.fachLabel))).run();
    tx.update(o2Flaschen).set({ fachLabel: neu })
      .where(and(inArray(o2Flaschen.lagerortId, ids), isNotNull(o2Flaschen.fachLabel), trifft(o2Flaschen.fachLabel))).run();
  }
  if (vorlagen.size > 0) {
    tx.update(templatePositionen).set({ fachLabel: neu })
      .where(and(inArray(templatePositionen.templateId, [...vorlagen]), trifft(templatePositionen.fachLabel))).run();
  }
  return ids;
}
