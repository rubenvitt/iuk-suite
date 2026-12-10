/**
 * Links für die Hallentafel ohne Anmeldung (IDA-409): ein Bildschirm in der Fahrzeughalle öffnet
 * `/hallentafel?k=<schluessel>` und sieht die Tafel, bis der Link widerrufen ist. Vorbild sind die Links
 * des Lagemonitors (`lagemonitor/_lib/links.ts`): 32 Zufallsbytes base64url, gespeichert nur der SHA-256,
 * den Schlüssel sieht die Verwaltung genau einmal (eigene Kopie, kein modulübergreifender Import).
 *
 * Der Schlüssel steht in der Abfrage, nicht hinter `#` wie beim Lagemonitor: die Tafel wird auf dem Server
 * gerechnet und braucht ihn bei jedem Abruf. Die Daten sind Prüftermine, keine Personaldaten; den Referrer
 * und Caches hält `VERTRAULICHE_ANSICHTEN` (`core/registry.ts`) heraus.
 */
import { createHash, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { FahrzeugeDb } from "../_db/client";
import { hallenlink } from "../_db/schema";

const SCHLUESSEL = /^[A-Za-z0-9_-]{43}$/;

export interface HallenlinkDTO {
  id: string;
  bezeichnung: string;
  angelegtAm: string;
  angelegtVon: string;
  zuletztGesehenAm: string | null;
}

const hashVon = (schluessel: string) => createHash("sha256").update(schluessel, "utf8").digest("hex");

export function listeHallenlinks(db: FahrzeugeDb): HallenlinkDTO[] {
  return db.select().from(hallenlink).orderBy(desc(hallenlink.angelegtAm)).all().map((l) => ({
    id: l.id,
    bezeichnung: l.bezeichnung,
    angelegtAm: l.angelegtAm.toISOString(),
    angelegtVon: l.angelegtVon,
    zuletztGesehenAm: l.zuletztGesehenAm?.toISOString() ?? null,
  }));
}

/** Legt einen Link an und gibt den Schlüssel zurück — das einzige Mal, dass er im Klartext existiert. */
export function legeHallenlinkAn(db: FahrzeugeDb, bezeichnung: string, von: string, jetzt = new Date()): { id: string; schluessel: string } {
  const schluessel = randomBytes(32).toString("base64url");
  const id = nanoid();
  db.insert(hallenlink).values({ id, bezeichnung, schluesselHash: hashVon(schluessel), angelegtAm: jetzt, angelegtVon: von }).run();
  return { id, schluessel };
}

/** Widerruft einen Link; der Bildschirm sieht beim nächsten Neuladen (etwa eine Minute) „nicht gefunden“. */
export function widerrufeHallenlink(db: FahrzeugeDb, id: string): boolean {
  return db.delete(hallenlink).where(eq(hallenlink.id, id)).run().changes > 0;
}

/** Prüft einen Schlüssel und vermerkt den Abruf. Der Vergleich läuft über den Hash im eindeutigen Index. */
export function hallenlinkGueltig(db: FahrzeugeDb, schluessel: unknown, jetzt = new Date()): boolean {
  if (typeof schluessel !== "string" || !SCHLUESSEL.test(schluessel)) return false;
  return db.update(hallenlink).set({ zuletztGesehenAm: jetzt }).where(eq(hallenlink.schluesselHash, hashVon(schluessel))).run().changes > 0;
}
