/**
 * Fotos erledigter Meldungen und ihrer Ergänzungen nach Ablauf der Frist löschen (IDA-523). Meldung, Ergänzungen und
 * Verlauf bleiben; `fotos` steht danach auf 0. Frist und Takt: `core/mangelfotos/frist.ts`.
 *
 * ⚠️ `erledigtAm` ist ein von Hand gewählter Tag und darf weit zurückliegen. Allein gerechnet, verlöre eine heute mit
 * altem Datum erledigte Meldung ihre Fotos sofort. Darum zählt der spätere Tag aus `erledigtAm` und letztem
 * Verlaufseintrag.
 *
 * Datei und Zeile laufen synchron in einer Transaktion; scheitert das Löschen, versucht es der nächste Lauf erneut.
 */
import { rmSync } from "node:fs";
import { and, eq, gt, inArray, max, or } from "drizzle-orm";
import { tagVon } from "@/core/mangelfotos/frist";
import type { FahrzeugeDb } from "../../_db/client";
import { fahrzeugmeldung, meldungsergaenzung, meldungsverlauf } from "../../_db/schema";
import { fotoPfad, MAX_FOTOS, type FotoArt } from "./fotos";

function entferne(art: FotoArt, id: string): void {
  for (let n = 0; n < MAX_FOTOS; n++) rmSync(fotoPfad(art, id, n), { force: true });
}

/** Löscht die Fotos aller Meldungen, die seit dem Tag `grenze` oder länger erledigt sind; liefert die Zahl der Meldungen. */
export function loescheAbgelaufeneFotos(db: FahrzeugeDb, grenze: string): number {
  return db.transaction((tx) => {
    const mitErgaenzung = tx.select({ id: meldungsergaenzung.meldungId }).from(meldungsergaenzung).where(gt(meldungsergaenzung.fotos, 0));
    const faellig = tx.select({ id: fahrzeugmeldung.id, erledigtAm: fahrzeugmeldung.erledigtAm, zuletzt: max(meldungsverlauf.am) })
      .from(fahrzeugmeldung).leftJoin(meldungsverlauf, eq(meldungsverlauf.meldungId, fahrzeugmeldung.id))
      .where(and(eq(fahrzeugmeldung.status, "erledigt"), or(gt(fahrzeugmeldung.fotos, 0), inArray(fahrzeugmeldung.id, mitErgaenzung))))
      .groupBy(fahrzeugmeldung.id).all()
      .filter((m) => m.erledigtAm !== null && m.erledigtAm <= grenze && (m.zuletzt === null || tagVon(m.zuletzt) <= grenze));
    let anzahl = 0;
    for (const { id } of faellig) {
      const ergaenzungen = tx.select({ id: meldungsergaenzung.id }).from(meldungsergaenzung)
        .where(and(eq(meldungsergaenzung.meldungId, id), gt(meldungsergaenzung.fotos, 0))).all();
      try {
        entferne("meldungen", id);
        for (const e of ergaenzungen) entferne("ergaenzungen", e.id);
      } catch (fehler) {
        console.error(`[fahrzeuge][mangelfotos] Fotos zu ${id} nicht gelöscht:`, fehler instanceof Error ? fehler.message : fehler);
        continue;
      }
      tx.update(fahrzeugmeldung).set({ fotos: 0 }).where(and(eq(fahrzeugmeldung.id, id), gt(fahrzeugmeldung.fotos, 0))).run();
      tx.update(meldungsergaenzung).set({ fotos: 0 }).where(and(eq(meldungsergaenzung.meldungId, id), gt(meldungsergaenzung.fotos, 0))).run();
      anzahl++;
    }
    return anzahl;
  });
}
