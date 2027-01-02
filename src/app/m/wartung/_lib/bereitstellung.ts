/**
 * WAS DIE GERÄTEWARTUNG FÜR ANDERE MODULE VERÖFFENTLICHT (IDA-477): ob ein Gerät des Lagerbuchs hier eine Akte
 * hat. Dann führt die Wartung seine MTK, und das Lagerbuch sperrt das Feld und verweist hierher. Dieselbe Bauform
 * wie `fahrzeuge/_lib/bereitstellung.ts`: das Lagerbuch liest nur diese Funktion, nie die Datenbank.
 */
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb, type WartungDb } from "../_db/client";
import { geraet } from "../_db/schema";

/** Die ID der Akte zu einem Gerät des Lagerbuchs, `null` ohne Akte. */
export function wartungsakteZuLagerbuch(lagerbuchId: string, db: Pick<WartungDb, "select"> = getDb()): string | null {
  return db.select({ id: geraet.id }).from(geraet).where(eq(geraet.lagerbuchId, lagerbuchId)).get()?.id ?? null;
}

/** Alle Akten zu Geräten des Lagerbuchs: Lagerbuch-ID → Akte. Was hier fehlt, hat die Wartung noch nicht bestätigt (IDA-559). */
export function aktenZuLagerbuch(db: Pick<WartungDb, "select"> = getDb()): Map<string, string> {
  return new Map(db.select({ id: geraet.id, lagerbuchId: geraet.lagerbuchId }).from(geraet).where(isNotNull(geraet.lagerbuchId)).all()
    .map((g) => [g.lagerbuchId!, g.id]));
}

/** Ein Gerät, das nur in der Wartung steht, mit dem Fach, in dem es auf dem Fahrzeug lagert. */
export interface WartungsgeraetImFach {
  id: string;
  name: string;
  /** Leer, solange kein Fach eingetragen ist. */
  fach: string;
}

/**
 * Die Geräte im Dienst, die auf einem Stammfahrzeug stehen und ihre Akte NICHT aus dem Lagerbuch haben
 * (`lagerbuchId` leer). Geräte aus dem Lagerbuch führt das Lagerbuch selbst; sie hier mitzugeben
 * zeigte sie dort doppelt. Das Lagerbuch zeigt sie nur lesend.
 */
export function wartungsgeraeteAufFahrzeug(
  fahrzeugId: string,
  db: Pick<WartungDb, "select"> = getDb(),
): WartungsgeraetImFach[] {
  return db.select({ id: geraet.id, name: geraet.name, fach: geraet.fach }).from(geraet)
    .where(and(eq(geraet.fahrzeugId, fahrzeugId), eq(geraet.aktiv, true), isNull(geraet.lagerbuchId)))
    .orderBy(asc(geraet.fach), asc(geraet.name)).all();
}
