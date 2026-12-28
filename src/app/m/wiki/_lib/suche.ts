/**
 * VOLLTEXTSUCHE ÜBER TITEL UND INHALT (FTS5, Tabelle `seiten_suche` aus der ersten Migration; Trigger an `seiten`
 * halten sie aktuell, Seiten im Papierkorb fehlen). Welche Bereiche durchsucht werden, entscheidet der Aufrufer
 * (`vorgaenge.ts`, `suchen`) aus den Rechten — hier wird nur in den übergebenen Bereichen gesucht.
 *
 * Die Eingabe wird nie als FTS-Syntax gelesen: jedes Wort wird zu einem Präfix-Term in Anführungszeichen, alle
 * müssen vorkommen. Umlaute und Akzente zählen nicht (`remove_diacritics 2`): „fuhrung“ findet „Führung“.
 */
import { sql } from "drizzle-orm";
import type { WikiDb } from "../_db/client";
import type { AuszugTeil } from "./typen";

const WOERTER_MAX = 8;
const AN = "\u0002";
const AUS = "\u0003";

/** Die FTS5-Anfrage zu einer Eingabe, oder `null`, wenn kein Wort übrig bleibt. */
export function ftsAnfrage(begriff: string): string | null {
  const woerter = (begriff.normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, WOERTER_MAX);
  if (woerter.length === 0) return null;
  return woerter.map((w) => `"${w}"*`).join(" ");
}

/** Markdown-Zeichen aus dem Auszug, damit dort Text steht und keine Tabellenstriche. */
function glaette(text: string): string {
  return text.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\]\([^)]*\)/g, "").replace(/[*_`#>|[\]]+/g, " ").replace(/\s+/g, " ");
}

export function auszugAus(roh: string): AuszugTeil[] {
  return roh.split(new RegExp(`[${AN}${AUS}]`))
    .map((stueck, i) => ({ text: glaette(stueck), treffer: i % 2 === 1 }))
    .filter((t) => t.text !== "");
}

export interface FtsTreffer { seiteId: string; bereichId: string; auszug: AuszugTeil[] }

/** Treffer in den genannten Bereichen, bester zuerst (bm25, Titel fünffach gewichtet). */
export function sucheInBereichen(db: WikiDb, bereichIds: readonly string[], begriff: string, grenze: number): FtsTreffer[] {
  const anfrage = ftsAnfrage(begriff);
  if (!anfrage || bereichIds.length === 0) return [];
  const zeilen = db.all<{ seite_id: string; bereich_id: string; auszug: string }>(sql`
    SELECT seite_id, bereich_id, snippet(seiten_suche, 3, ${AN}, ${AUS}, '…', 14) AS auszug
    FROM seiten_suche
    WHERE seiten_suche MATCH ${anfrage}
      AND bereich_id IN (SELECT value FROM json_each(${JSON.stringify(bereichIds)}))
    ORDER BY bm25(seiten_suche, 0, 0, 5.0, 1.0)
    LIMIT ${grenze}`);
  return zeilen.map((z) => ({ seiteId: z.seite_id, bereichId: z.bereich_id, auszug: auszugAus(z.auszug) }));
}
