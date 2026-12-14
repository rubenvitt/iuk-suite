/**
 * WAS DIE GERÄTEWARTUNG FÜR ANDERE MODULE VERÖFFENTLICHT (IDA-477): ob ein Gerät des Lagerbuchs hier eine Akte
 * hat. Dann führt die Wartung seine MTK, und das Lagerbuch sperrt das Feld und verweist hierher. Dieselbe Bauform
 * wie `fahrzeuge/_lib/bereitstellung.ts`: das Lagerbuch liest nur diese Funktion, nie die Datenbank.
 */
import { eq } from "drizzle-orm";
import { getDb, type WartungDb } from "../_db/client";
import { geraet } from "../_db/schema";

/** Die ID der Akte zu einem Gerät des Lagerbuchs, `null` ohne Akte. */
export function wartungsakteZuLagerbuch(lagerbuchId: string, db: Pick<WartungDb, "select"> = getDb()): string | null {
  return db.select({ id: geraet.id }).from(geraet).where(eq(geraet.lagerbuchId, lagerbuchId)).get()?.id ?? null;
}
