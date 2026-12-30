/**
 * Fotos behobener Mängel nach Ablauf der Frist löschen (IDA-525). Mangel und Verlauf bleiben; `foto` steht danach auf
 * `false`, damit die Verwaltung kein fehlendes Bild anzeigt. Frist und Takt: `core/mangelfotos/frist.ts`.
 *
 * Datei und Zeile laufen synchron in einer Transaktion; scheitert das Löschen, versucht es der nächste Lauf erneut.
 */
import { rmSync } from "node:fs";
import { and, eq, isNotNull } from "drizzle-orm";
import { tagVon } from "@/core/mangelfotos/frist";
import type { WartungDb } from "../_db/client";
import { mangel } from "../_db/schema";
import { fotoPfad } from "./fotos";

/** Löscht die Fotos aller Mängel, die am Tag `grenze` oder davor behoben wurden; liefert die Zahl der Mängel. */
export function loescheAbgelaufeneFotos(db: WartungDb, grenze: string): number {
  return db.transaction((tx) => {
    const faellig = tx.select({ id: mangel.id, behobenAm: mangel.behobenAm }).from(mangel)
      .where(and(isNotNull(mangel.behobenAm), eq(mangel.foto, true))).all()
      .filter((m) => tagVon(new Date(m.behobenAm!)) <= grenze);
    let anzahl = 0;
    for (const { id } of faellig) {
      try {
        rmSync(fotoPfad(id), { force: true });
      } catch (fehler) {
        console.error(`[wartung][mangelfotos] Foto zu ${id} nicht gelöscht:`, fehler instanceof Error ? fehler.message : fehler);
        continue;
      }
      tx.update(mangel).set({ foto: false }).where(eq(mangel.id, id)).run();
      anzahl++;
    }
    return anzahl;
  });
}
