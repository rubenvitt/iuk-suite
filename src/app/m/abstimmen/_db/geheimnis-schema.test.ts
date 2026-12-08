import { describe, expect, it } from "vitest";
import { testDb } from "../_lib/testDb";

/*
 * Das Wahlgeheimnis im Schema festgenagelt (Spec „Wahlgeheimnis — technische Deckung"): Urne und
 * Stimmzettel tragen nur Kennung, Wahl und Inhalt, sind `WITHOUT ROWID` (keine Eingangsreihenfolge), und
 * die Code-Tabelle kennt keinen Zeitpunkt. Wer hier eine Spalte ergänzt, bricht diesen Test — gewollt.
 */
type Roh = { $client: { prepare(sql: string): { all(...p: unknown[]): unknown[]; get(...p: unknown[]): unknown } } };

function spalten(tabelle: string): string[] {
  const db = testDb() as unknown as Roh;
  return (db.$client.prepare(`PRAGMA table_info('${tabelle}')`).all() as { name: string }[]).map((s) => s.name);
}

function sql(tabelle: string): string {
  const db = testDb() as unknown as Roh;
  return (db.$client.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(tabelle) as { sql: string }).sql;
}

describe("Schema des Wahlgeheimnisses", () => {
  it("wahl_urne hat genau id, wahl_id, chiffre", () => {
    expect(spalten("wahl_urne")).toEqual(["id", "wahl_id", "chiffre"]);
  });

  it("wahl_stimmzettel hat genau id, wahl_id, inhalt", () => {
    expect(spalten("wahl_stimmzettel")).toEqual(["id", "wahl_id", "inhalt"]);
  });

  it("wahl_codes hat keine Spalte für Zeit, IP oder Gerät", () => {
    for (const s of spalten("wahl_codes")) expect(s).not.toMatch(/zeit|am|ip|erstellt|geraet|datum|tag/);
  });

  it("Urne und Stimmzettel sind WITHOUT ROWID", () => {
    expect(sql("wahl_urne")).toMatch(/WITHOUT ROWID/i);
    expect(sql("wahl_stimmzettel")).toMatch(/WITHOUT ROWID/i);
  });
});
