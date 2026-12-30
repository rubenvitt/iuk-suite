/**
 * Fotos erledigter Mängel nach Ablauf der Frist löschen (IDA-523). Die Meldung selbst bleibt; `fotos` steht danach auf 0,
 * damit die Verwaltung kein fehlendes Bild anzeigt. Frist und Takt: `core/mangelfotos/frist.ts`.
 *
 * Datei und Zeile laufen synchron in einer Transaktion: ein „Wieder öffnen" kommt nicht dazwischen, und scheitert das
 * Löschen, bleibt die Zahl stehen und der nächste Lauf versucht es erneut.
 */
import { rmSync } from "node:fs";
import { and, eq, gt, isNotNull } from "drizzle-orm";
import { starteMangelfotoTakt, tagVon } from "@/core/mangelfotos/frist";
import { getDb, type DB } from "../../_db/client";
import { maengel } from "../../_db/schema";
import { fotoPfad, MAX_FOTOS } from "./fotos";

/** Löscht die Fotos aller Mängel, die am Tag `grenze` oder davor erledigt wurden; liefert die Zahl der Mängel. */
export function loescheAbgelaufeneFotos(db: DB, grenze: string): number {
  return db.transaction((tx) => {
    const faellig = tx.select({ id: maengel.id, erledigtAt: maengel.erledigtAt }).from(maengel)
      .where(and(isNotNull(maengel.erledigtAt), gt(maengel.fotos, 0))).all()
      .filter((m) => tagVon(m.erledigtAt!) <= grenze);
    let anzahl = 0;
    for (const { id } of faellig) {
      try {
        for (let n = 0; n < MAX_FOTOS; n++) rmSync(fotoPfad(id, n), { force: true });
      } catch (fehler) {
        console.error(`[lagerbuch][mangelfotos] Fotos zu ${id} nicht gelöscht:`, fehler instanceof Error ? fehler.message : fehler);
        continue;
      }
      tx.update(maengel).set({ fotos: 0 }).where(eq(maengel.id, id)).run();
      anzahl++;
    }
    return anzahl;
  });
}

export function starteLagerbuchHintergrund(): void {
  starteMangelfotoTakt("lagerbuch", (grenze) => loescheAbgelaufeneFotos(getDb(), grenze));
}
