import { createHash } from "node:crypto";

import { eq, lt } from "drizzle-orm";

import { getDb } from "@/core/konto/_db/client";
import { sitzungWiderruf, totesRefreshToken } from "@/core/konto/_db/schema";

/** Die Epoche der Person in Unix-Sekunden, `null` ohne Widerruf. */
export function widerrufenAb(sub: string | undefined): number | null {
  if (!sub) return null;
  return getDb()
    .select({ widerrufenAb: sitzungWiderruf.widerrufenAb })
    .from(sitzungWiderruf)
    .where(eq(sitzungWiderruf.sub, sub))
    .get()?.widerrufenAb ?? null;
}

/**
 * „Ist diese Sitzung widerrufen?" — die Frage, die der `jwt`-Callback bei JEDER
 * Anfrage stellt.
 *
 * Ein `SELECT` ueber den Primaerschluessel, better-sqlite3, synchron: im
 * einstelligen Mikrosekundenbereich. BEWUSST OHNE ZWISCHENSPEICHER — er braechte
 * hier nichts Messbares und traete die Zusage „gilt sofort" wieder los, sobald
 * es je einen zweiten Prozess gibt.
 *
 * Ohne `sub` gibt es nichts zu vergleichen: dann `false`. Fail-closed waere hier
 * falsch — es wuerde jede Sitzung ohne Kennung abschieszen, statt die eine
 * widerrufene zu treffen.
 */
export function istWiderrufen(
  sub: string | undefined,
  angemeldetSeit: number | undefined,
): boolean {
  const ab = widerrufenAb(sub);
  if (ab === null) return false;

  // Fehlendes `angemeldetSeit` gilt als 0 — Bestandstokens tragen das Feld
  // nicht und sind nach einem Widerruf tot. Gleichstand gilt als gueltig, siehe
  // den Grenzfall in `widerruf.test.ts`.
  return (angemeldetSeit ?? 0) < ab;
}

/**
 * Zieht die Grenze neu. `jetztSekunden` ist nur fuer Tests da; im Betrieb
 * gewinnt immer die Gegenwart.
 */
export function widerrufeAlleSitzungen(sub: string, jetztSekunden?: number): void {
  const ab = jetztSekunden ?? Math.floor(Date.now() / 1000);
  const jetzt = new Date();
  getDb()
    .insert(sitzungWiderruf)
    .values({ sub, widerrufenAb: ab, aktualisiertAm: jetzt })
    .onConflictDoUpdate({
      target: sitzungWiderruf.sub,
      set: { widerrufenAb: ab, aktualisiertAm: jetzt },
    })
    .run();
}

/** Der Fingerabdruck eines Tokens in `konto.db` — das Token selbst steht nie dort. */
export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

/** Laenger als die Sitzung (30 Tage, `core/auth/config.ts`): danach ist das Cookie von selbst abgelaufen. */
const TOT_AUFBEWAHREN_MS = 31 * 24 * 60 * 60 * 1000;

/** Haelt das endgueltige Urteil von Pocket ID fest (`invalid_grant`) — fuer alle Wege, nicht nur fuer den schreibenden. */
export function vermerkeTotesRefreshToken(token: unknown, jetzt = new Date()): void {
  if (typeof token !== "string" || token === "") return;
  const db = getDb();
  db.delete(totesRefreshToken).where(lt(totesRefreshToken.gestorbenAm, new Date(jetzt.getTime() - TOT_AUFBEWAHREN_MS))).run();
  db.insert(totesRefreshToken).values({ hash: tokenHash(token), gestorbenAm: jetzt }).onConflictDoNothing().run();
}

/** Hat Pocket ID dieses Refresh-Token schon endgueltig abgelehnt? */
export function istTotesRefreshToken(token: unknown): boolean {
  if (typeof token !== "string" || token === "") return false;
  return getDb().select({ hash: totesRefreshToken.hash }).from(totesRefreshToken)
    .where(eq(totesRefreshToken.hash, tokenHash(token))).get() !== undefined;
}
