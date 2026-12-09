import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openModuleDatabase } from "@/core/db";
import type { AbstimmenDb } from "../../_db/client";
import * as schema from "../../_db/schema";
import { wahlen } from "../../_db/schema";
import { testDb } from "../testDb";
import { beteiligung, ergebnisFuer, ergebnisZeichen, ladeWahl, oeffentlichesErgebnis, wahlPerBeamer } from "./abfragen";
import { loescheWahl } from "./loeschen";
import { legeWahlAn } from "./schreiben";
import { offeneTestWahl, setzeErgebnisOeffentlich, TEST_EINGABE, zaehleTestWahl } from "./testWahl";

type Roh = {
  prepare(sql: string): { all(...p: unknown[]): unknown[]; get(...p: unknown[]): unknown; run(...p: unknown[]): unknown };
  pragma(sql: string, opt?: { simple?: boolean }): unknown;
};

let db: AbstimmenDb;
const roh = () => (db as unknown as { $client: Roh }).$client;

const vorher = process.env.AUTH_SECRET;
beforeAll(() => { process.env.AUTH_SECRET = "test-geheimnis-fuer-abstimmen"; });
afterAll(() => { if (vorher === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = vorher; });
beforeEach(() => { db = testDb(); });

/** Jede Tabelle der Moduldatenbank mit einer Spalte `wahl_id` — aus dem Schema gelesen, nicht aufgezählt. */
function tabellenMitWahlbezug(): string[] {
  const tabellen = roh().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%'").all() as { name: string }[];
  return tabellen
    .map((t) => t.name)
    .filter((name) => (roh().prepare("SELECT name FROM pragma_table_info(?)").all(name) as { name: string }[]).some((s) => s.name === "wahl_id"));
}

function zeilenZurWahl(id: string): Record<string, number> {
  const je: Record<string, number> = {
    wahlen: (roh().prepare("SELECT count(*) AS n FROM wahlen WHERE id = ?").get(id) as { n: number }).n,
  };
  for (const t of tabellenMitWahlbezug()) je[t] = (roh().prepare(`SELECT count(*) AS n FROM "${t}" WHERE wahl_id = ?`).get(id) as { n: number }).n;
  return je;
}

/** Eine ausgezählte Wahl mit Stimmzetteln, einem ungültigen Code und (absichtlich) einer Urnenzeile: jede Tabelle belegt. */
async function volleWahl(besitzer = "sub-leitung") {
  const w = await offeneTestWahl(db, besitzer, 6);
  roh().prepare("INSERT INTO wahl_urne (id, wahl_id, chiffre) VALUES (?, ?, 'x')").run(`u-${w.id}`, w.id);
  roh().prepare("INSERT INTO wahl_stimmzettel (id, wahl_id, inhalt) VALUES (?, ?, '{}')").run(`z-${w.id}`, w.id);
  roh().prepare("UPDATE wahl_codes SET ungueltig = 1, lesbar = NULL WHERE wahl_id = ? AND nummer = 6").run(w.id);
  zaehleTestWahl(db, w);
  setzeErgebnisOeffentlich(db, w.id, true);
  return ladeWahl(db, w.id)!;
}

describe("loescheWahl", () => {
  it("kennt jede Tabelle mit Wahlbezug (kommt eine dazu, prüfen die Tests unten sie mit)", () => {
    expect(tabellenMitWahlbezug().sort()).toEqual(["wahl_codes", "wahl_ergebnis", "wahl_kandidaten", "wahl_stimmzettel", "wahl_urne"]);
  });

  it("ausgezählt: danach steht in keiner Tabelle mehr eine Zeile zur Wahl — andere Wahlen bleiben", async () => {
    const w = await volleWahl();
    const andere = await volleWahl("sub-andere");
    const vorherAndere = zeilenZurWahl(andere.id);
    expect(Object.values(zeilenZurWahl(w.id)).every((n) => n > 0)).toBe(true);

    expect(loescheWahl(db, w.id)).toBe(true);

    expect(Object.values(zeilenZurWahl(w.id)).every((n) => n === 0)).toBe(true);
    expect(zeilenZurWahl(andere.id)).toEqual(vorherAndere);
  });

  it("Entwurf: lässt sich löschen", () => {
    const id = legeWahlAn(db, "sub-leitung", TEST_EINGABE);
    expect(loescheWahl(db, id)).toBe(true);
    expect(Object.values(zeilenZurWahl(id)).every((n) => n === 0)).toBe(true);
  });

  it("offen oder geschlossen: nicht — nichts ändert sich", async () => {
    const w = await offeneTestWahl(db);
    const stand = zeilenZurWahl(w.id);
    expect(loescheWahl(db, w.id)).toBe(false);
    db.update(wahlen).set({ status: "geschlossen" }).where(eq(wahlen.id, w.id)).run();
    expect(loescheWahl(db, w.id)).toBe(false);
    expect(zeilenZurWahl(w.id)).toEqual(stand);
  });

  it("offen mit abgelaufener Frist (also geschlossen, aber nicht ausgezählt): nicht", async () => {
    const w = await offeneTestWahl(db);
    db.update(wahlen).set({ frist: Date.now() - 1000 }).where(eq(wahlen.id, w.id)).run();
    expect(loescheWahl(db, w.id)).toBe(false);
    expect(ladeWahl(db, w.id)).not.toBeNull();
  });

  it("unbekannte Wahl → false", () => {
    expect(loescheWahl(db, "gibt-es-nicht")).toBe(false);
  });

  it("schaltet secure_delete auf der Verbindung ein, damit gelöschte Seiten überschrieben werden", async () => {
    const w = await volleWahl();
    loescheWahl(db, w.id);
    expect(roh().pragma("secure_delete", { simple: true })).toBe(1);
  });

  it("auf einer Datei im WAL-Modus: danach ist das WAL leer, und weder Datenbank noch WAL enthalten den Titel", () => {
    const ordner = mkdtempSync(join(tmpdir(), "abstimmen-loeschen-"));
    const pfad = join(ordner, "abstimmen.db");
    const roh = openModuleDatabase(pfad);
    try {
      const dateiDb = drizzle(roh, { schema }) as unknown as AbstimmenDb;
      migrate(dateiDb, { migrationsFolder: "src/app/m/abstimmen/_db/migrations" });
      const titel = "Unverwechselbarer Titel 7f3a9c";
      const id = legeWahlAn(dateiDb, "sub-leitung", { ...TEST_EINGABE, titel });
      roh.pragma("wal_checkpoint(TRUNCATE)");
      expect(readFileSync(pfad).includes(titel)).toBe(true);

      expect(loescheWahl(dateiDb, id)).toBe(true);

      expect(statSync(`${pfad}-wal`).size).toBe(0);
      expect(readFileSync(pfad).includes(titel)).toBe(false);
    } finally {
      roh.close();
      rmSync(ordner, { recursive: true, force: true });
    }
  });

  it("öffentliche Wege finden die gelöschte Wahl nicht mehr", async () => {
    const w = await volleWahl();
    const zeichen = await ergebnisZeichen(w.id);
    expect(await oeffentlichesErgebnis(db, zeichen)).not.toBeNull();
    loescheWahl(db, w.id);
    expect(ladeWahl(db, w.id)).toBeNull();
    expect(wahlPerBeamer(db, w.beamerGeheimnis)).toBeNull();
    expect(await oeffentlichesErgebnis(db, zeichen)).toBeNull();
    expect(ergebnisFuer(db, w.id)).toBeNull();
    expect(beteiligung(db, w.id)).toMatchObject({ abgegeben: 0, ausgegeben: 0 });
  });
});
