/**
 * LINKS OHNE ANMELDUNG (IDA-409, IDA-490): der gemeinsame Kern von Hallenlink und Meldelink. Wer den Schlüssel
 * hat, kommt hinein, bis der Link widerrufen ist: 32 Zufallsbytes base64url, gespeichert nur der SHA-256, den
 * Schlüssel sieht die Verwaltung genau einmal. Nur serverseitig.
 */
import { createHash, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { FahrzeugeDb } from "../_db/client";
import type { hallenlink, meldelink } from "../_db/schema";

const SCHLUESSEL = /^[A-Za-z0-9_-]{43}$/;

export interface LinkDTO {
  id: string;
  bezeichnung: string;
  angelegtAm: string;
  angelegtVon: string;
  zuletztGesehenAm: string | null;
}

const hashVon = (schluessel: string) => createHash("sha256").update(schluessel, "utf8").digest("hex");

export function linkSpeicher(quelle: typeof hallenlink | typeof meldelink) {
  // Beide Tabellen haben dieselben Spalten; nur ihr Name unterscheidet die Typen.
  const tabelle = quelle as typeof hallenlink;
  return {
    liste(db: FahrzeugeDb): LinkDTO[] {
      return db.select().from(tabelle).orderBy(desc(tabelle.angelegtAm)).all().map((l) => ({
        id: l.id,
        bezeichnung: l.bezeichnung,
        angelegtAm: l.angelegtAm.toISOString(),
        angelegtVon: l.angelegtVon,
        zuletztGesehenAm: l.zuletztGesehenAm?.toISOString() ?? null,
      }));
    },

    /** Legt einen Link an und gibt den Schlüssel zurück — das einzige Mal, dass er im Klartext existiert. */
    legeAn(db: FahrzeugeDb, bezeichnung: string, von: string, jetzt = new Date(), zusatz: { anzeige?: string[] } = {}): { id: string; schluessel: string } {
      const schluessel = randomBytes(32).toString("base64url");
      const id = nanoid();
      db.insert(tabelle).values({ id, bezeichnung, schluesselHash: hashVon(schluessel), angelegtAm: jetzt, angelegtVon: von, ...zusatz }).run();
      return { id, schluessel };
    },

    widerrufe(db: FahrzeugeDb, id: string): boolean {
      return db.delete(tabelle).where(eq(tabelle.id, id)).run().changes > 0;
    },

    /** Prüft einen Schlüssel und vermerkt den Abruf. Der Vergleich läuft über den Hash im eindeutigen Index. */
    pruefe(db: FahrzeugeDb, schluessel: unknown, jetzt = new Date()): { id: string; bezeichnung: string } | null {
      if (typeof schluessel !== "string" || !SCHLUESSEL.test(schluessel)) return null;
      return db.update(tabelle).set({ zuletztGesehenAm: jetzt }).where(eq(tabelle.schluesselHash, hashVon(schluessel)))
        .returning({ id: tabelle.id, bezeichnung: tabelle.bezeichnung }).get() ?? null;
    },
  };
}
