/**
 * API-SCHLÜSSEL DES WIKIS: einer je Anwendung, mit Name, Recht (lesen oder lesen+schreiben) und Bereichen.
 * Aufbau `wk_` plus 32 Zufallsbytes base64url (43 Zeichen). Gespeichert wird nur der SHA-256 und der Anfang
 * (`wk_` plus vier Zeichen); den Klartext sieht die Verwaltung genau einmal, beim Anlegen. Geprüft wird über den
 * Hash im eindeutigen Index (Vorbild `lagemonitor/_lib/schluessel.ts`), ein Zeitunterschied verrät nichts über den
 * Schlüssel. Widerrufen ist endgültig. Nur serverseitig.
 */
import { createHash, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { WikiDb } from "../_db/client";
import { apiSchluessel } from "../_db/schema";
import type { Akteur, Recht, SchluesselDTO } from "./typen";

export const SCHLUESSEL_PRAEFIX = "wk_";
const MUSTER = /^wk_[A-Za-z0-9_-]{43}$/;
const BEARER = /^Bearer (wk_[A-Za-z0-9_-]{43})$/;
/** „Zuletzt benutzt“ wird höchstens einmal je Minute geschrieben, nicht bei jeder Anfrage. */
const BERUEHRT_TAKT_MS = 60_000;

export function neuerSchluessel(): string {
  return SCHLUESSEL_PRAEFIX + randomBytes(32).toString("base64url");
}

export function schluesselHash(schluessel: string): string {
  return createHash("sha256").update(schluessel, "utf8").digest("hex");
}

/** Der Schlüssel aus `Authorization: Bearer wk_…`, sonst `null`. */
export function bearerAus(kopf: string | null | undefined): string | null {
  return BEARER.exec(kopf ?? "")?.[1] ?? null;
}

function dto(z: typeof apiSchluessel.$inferSelect): SchluesselDTO {
  return {
    id: z.id, name: z.name, anfang: z.anfang, recht: z.recht, bereichIds: z.bereichIds,
    angelegtAm: z.angelegtAm, zuletztAm: z.zuletztAm, widerrufenAm: z.widerrufenAm,
  };
}

export function listeSchluessel(db: WikiDb): SchluesselDTO[] {
  return db.select().from(apiSchluessel).orderBy(desc(apiSchluessel.angelegtAm)).all().map(dto);
}

/** Legt an und gibt den Klartext zurück — das einzige Mal, dass er existiert. */
export function legeSchluesselAn(
  db: WikiDb, id: string, e: { name: string; recht: Recht; bereichIds: string[] }, jetzt: number,
): { schluessel: SchluesselDTO; klartext: string } {
  const klartext = neuerSchluessel();
  const zeile = db.insert(apiSchluessel).values({
    id, name: e.name, hash: schluesselHash(klartext), anfang: klartext.slice(0, SCHLUESSEL_PRAEFIX.length + 4),
    recht: e.recht, bereichIds: e.bereichIds, angelegtAm: jetzt,
  }).returning().get();
  return { schluessel: dto(zeile), klartext };
}

/** Widerruft (endgültig). `false`, wenn es den Schlüssel nicht gibt oder er schon widerrufen ist. */
export function widerrufeSchluessel(db: WikiDb, id: string, jetzt: number): boolean {
  const z = db.select({ w: apiSchluessel.widerrufenAm }).from(apiSchluessel).where(eq(apiSchluessel.id, id)).get();
  if (!z || z.w !== null) return false;
  db.update(apiSchluessel).set({ widerrufenAm: jetzt }).where(eq(apiSchluessel.id, id)).run();
  return true;
}

/**
 * Prüft einen Schlüssel (Klartext, z. B. aus `bearerAus`) und vermerkt „zuletzt benutzt“. Unbekannt, falsch
 * geformt oder widerrufen → `null`.
 */
export function schluesselPruefen(db: WikiDb, klartext: string | null | undefined, jetzt: number): Extract<Akteur, { art: "schluessel" }> | null {
  if (!klartext || !MUSTER.test(klartext)) return null;
  const z = db.select().from(apiSchluessel).where(eq(apiSchluessel.hash, schluesselHash(klartext))).get();
  if (!z || z.widerrufenAm !== null) return null;
  if (z.zuletztAm === null || jetzt - z.zuletztAm >= BERUEHRT_TAKT_MS) {
    db.update(apiSchluessel).set({ zuletztAm: jetzt }).where(eq(apiSchluessel.id, z.id)).run();
  }
  return { art: "schluessel", id: z.id, name: z.name, recht: z.recht, bereichIds: z.bereichIds };
}
