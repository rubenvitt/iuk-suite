/**
 * DER FREIGABELINK EINES BEREICHS: eine geheime Adresse (`/o/<token>`), über die alle Seiten des Bereichs ohne
 * Anmeldung lesbar sind, auch später angelegte. Gültig unbegrenzt, 30 oder 90 Tage ab Einschalten bzw. Erzeugen;
 * „Neuen Link erzeugen“ macht den alten sofort ungültig; Abschalten behält den Token (wieder an = derselbe Link).
 *
 * Der Token sind 18 Zufallsbytes base64url (24 Zeichen, 144 Bit). Er steht im Klartext am Bereich, weil die
 * Verwaltung den Link wieder anzeigt; aufgelöst wird er nur über seinen SHA-256 im eindeutigen Index. So vergleicht
 * kein Code Zeichen für Zeichen mit dem Geheimnis, und die Laufzeit der Suche verrät nichts darüber.
 *
 * Gezählt wird je Tag und Bereich, ohne IP und ohne Personenbezug (`freigabe_aufrufe`). Nur serverseitig.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gte, sql } from "drizzle-orm";
import { zeitFormat } from "@/core/zeit";
import type { WikiDb } from "../_db/client";
import { bereiche, freigabeAufrufe } from "../_db/schema";
import type { FreigabeGueltigkeit } from "./typen";

const TAG_MS = 86_400_000;
export const FREIGABE_TOKEN_MUSTER = /^[A-Za-z0-9_-]{24}$/;

export function neuerFreigabeToken(): string {
  return randomBytes(18).toString("base64url");
}

export function freigabeHash(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Kalendertag `JJJJ-MM-TT` in der Suite-Zone (je Aufruf, nie auf Modulebene eingefroren). */
export function tagInZone(ms: number): string {
  return zeitFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

type FreigabeFelder = Pick<typeof bereiche.$inferSelect, "freigabeAn" | "freigabeToken" | "freigabeAblaufAm">;

export function freigabeAbgelaufen(b: FreigabeFelder, jetzt: number): boolean {
  return b.freigabeAblaufAm !== null && b.freigabeAblaufAm <= jetzt;
}

/** An, mit Token und nicht abgelaufen — nur dann öffnet der Link. */
export function freigabeAktiv(b: FreigabeFelder, jetzt: number): boolean {
  return b.freigabeAn && b.freigabeToken !== null && !freigabeAbgelaufen(b, jetzt);
}

export function ablaufAus(gueltigTage: FreigabeGueltigkeit, ab: number): number | null {
  return gueltigTage === null ? null : ab + gueltigTage * TAG_MS;
}

/**
 * Schaltet ein (ohne Token: erzeugt einen) und setzt die Gültigkeit ab `jetzt`. `neu` erzeugt immer einen neuen
 * Token — der alte öffnet danach nichts mehr.
 */
export function freigabeSetzen(db: WikiDb, bereichId: string, gueltigTage: FreigabeGueltigkeit, neu: boolean, jetzt: number): void {
  const b = db.select({ token: bereiche.freigabeToken }).from(bereiche).where(eq(bereiche.id, bereichId)).get();
  if (!b) return;
  const token = neu || !b.token ? neuerFreigabeToken() : b.token;
  db.update(bereiche).set({
    freigabeAn: true, freigabeToken: token, freigabeHash: freigabeHash(token), freigabeGueltigTage: gueltigTage,
    freigabeAblaufAm: ablaufAus(gueltigTage, jetzt), geaendertAm: jetzt,
  }).where(eq(bereiche.id, bereichId)).run();
}

export function freigabeAus(db: WikiDb, bereichId: string, jetzt: number): void {
  db.update(bereiche).set({ freigabeAn: false, geaendertAm: jetzt }).where(eq(bereiche.id, bereichId)).run();
}

/**
 * Der Bereich zu einem Token, oder `null` — für ein falsch geformtes, unbekanntes, abgeschaltetes oder
 * abgelaufenes gleichermaßen (die Leseansicht sagt in jedem Fall dasselbe).
 */
export function bereichAusFreigabe(db: WikiDb, token: string, jetzt: number): typeof bereiche.$inferSelect | null {
  if (!FREIGABE_TOKEN_MUSTER.test(token)) return null;
  const b = db.select().from(bereiche).where(eq(bereiche.freigabeHash, freigabeHash(token))).get();
  return b && freigabeAktiv(b, jetzt) ? b : null;
}

/** Zählt einen Aufruf (Tag in der Suite-Zone) und vermerkt die Zeit. */
export function aufrufZaehlen(db: WikiDb, bereichId: string, jetzt: number): void {
  db.insert(freigabeAufrufe).values({ bereichId, tag: tagInZone(jetzt), anzahl: 1, zuletztAm: jetzt })
    .onConflictDoUpdate({
      target: [freigabeAufrufe.bereichId, freigabeAufrufe.tag],
      set: { anzahl: sql`${freigabeAufrufe.anzahl} + 1`, zuletztAm: jetzt },
    }).run();
}

/** Aufrufe der letzten 30 Tage (heute eingeschlossen) und der letzte Aufruf überhaupt. */
export function aufrufStatistik(db: WikiDb, bereichId: string, jetzt: number): { aufrufe30Tage: number; letzterAufruf: number | null } {
  const ab = tagInZone(jetzt - 29 * TAG_MS);
  const summe = db.select({ n: sql<number>`coalesce(sum(${freigabeAufrufe.anzahl}), 0)` }).from(freigabeAufrufe)
    .where(and(eq(freigabeAufrufe.bereichId, bereichId), gte(freigabeAufrufe.tag, ab))).get();
  const letzter = db.select({ am: sql<number | null>`max(${freigabeAufrufe.zuletztAm})` }).from(freigabeAufrufe)
    .where(eq(freigabeAufrufe.bereichId, bereichId)).get();
  return { aufrufe30Tage: Number(summe?.n ?? 0), letzterAufruf: letzter?.am ?? null };
}
