/**
 * „VON ALLEN GERÄTEN ABMELDEN“ GILT AUCH FÜR MCP-CLIENTS (IDA-516). Deren Tokens stellt Pocket ID aus, und ein
 * erneuertes Zugriffstoken verrät nicht, wann sich die Person angemeldet hat. Deshalb die Umkehrung: hat eine Person
 * eine Epoche, gilt für sie nur noch, was der MCP-Host danach selbst vermittelt hat (`m/mcp/token/route.ts`) — alles
 * Unbekannte ist von vorher. Ohne Epoche steht hier nichts und wird nichts geprüft.
 */
import { eq, lt } from "drizzle-orm";
import { getDb } from "@/core/konto/_db/client";
import { mcpAnmeldung } from "@/core/konto/_db/schema";
import { istWiderrufen, tokenHash, widerrufenAb } from "@/core/konto/widerruf";

/** So lange bleibt ein Token vermerkt; ein Refresh vermerkt das nächste neu. */
const AUFBEWAHREN_MS = 31 * 24 * 60 * 60 * 1000;

/** Wann sich die Person für dieses Token angemeldet hat (Unix-Sekunden); `undefined` = nicht vermerkt. */
export function mcpAngemeldetSeit(token: string): number | undefined {
  return getDb().select({ seit: mcpAnmeldung.angemeldetSeit }).from(mcpAnmeldung)
    .where(eq(mcpAnmeldung.hash, tokenHash(token))).get()?.seit;
}

/** Stammt dieses Token aus einer Anmeldung vor der Epoche der Person (oder aus einer unbekannten)? */
export function istMcpWiderrufen(sub: string, token: string): boolean {
  return widerrufenAb(sub) !== null && istWiderrufen(sub, mcpAngemeldetSeit(token));
}

/** Vermerkt die Tokens einer Antwort — nur für Personen mit Epoche. */
export function vermerkeMcpAnmeldung(sub: string, tokens: readonly string[], angemeldetSeit: number, jetzt = Date.now()): void {
  if (widerrufenAb(sub) === null || tokens.length === 0) return;
  const db = getDb();
  db.delete(mcpAnmeldung).where(lt(mcpAnmeldung.laeuftAb, new Date(jetzt))).run();
  const laeuftAb = new Date(jetzt + AUFBEWAHREN_MS);
  db.insert(mcpAnmeldung).values(tokens.map((t) => ({ hash: tokenHash(t), sub, angemeldetSeit, laeuftAb }))).onConflictDoNothing().run();
}
