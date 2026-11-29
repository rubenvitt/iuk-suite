import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { artikel, buchungen, chargen, lagerorte, sollPositionen, tokens } from "../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { ENTNAHMEBOX_ID, HANDLAGER_ID } from "../konstanten";
import { entferneAndereEinheiten } from "./aufraeumen";
import { bereiteDemoVor } from "./vorbereiten";

let t: TestDb;
const FRUEHER = new Date("2026-11-01T10:00:00Z");
const zahl = (sql: string) => (t.sqlite.prepare(sql).get() as { n: number }).n;

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-demo-aufraeumen-");
  const { db } = t;
  for (const id of [HANDLAGER_ID, ENTNAHMEBOX_ID]) {
    if (!db.select().from(lagerorte).all().some((o) => o.id === id)) {
      db.insert(lagerorte).values({ id, name: id, typ: "lager" }).run();
    }
  }
  db.insert(lagerorte).values([
    { id: "rtw", name: "RTW 1", typ: "fahrzeug", kennung: "RTW1", einheitenart: "fahrzeug" },
    { id: "ktw", name: "KTW 7", typ: "fahrzeug", kennung: "K7", einheitenart: "fahrzeug" },
    { id: "tasche", name: "Rucksack", typ: "fahrzeug", einheitenart: "tasche" },
  ]).run();
  db.insert(artikel).values({ id: "a1", name: "Kompresse", einheit: "Stk.", fach: "F", createdAt: FRUEHER }).run();
  db.insert(chargen).values({ id: "c1", artikelId: "a1", chargenNr: "L1", verfall: "2028-01", createdAt: FRUEHER }).run();
  for (const [id, ort, menge] of [["b1", "rtw", 5], ["b2", "ktw", 4], ["b3", HANDLAGER_ID, 9]] as const) {
    db.insert(buchungen).values({
      id, ts: FRUEHER, typ: "zugang", artikelId: "a1", chargeId: "c1", lagerortId: ort, menge, quelleTyp: "oidc", quelleId: "u1",
    }).run();
  }
  db.insert(sollPositionen).values({ id: "s-ktw", fahrzeugId: "ktw", artikelId: "a1", soll: 4, fachLabel: "F" }).run();
  db.insert(tokens).values({ id: "t-ktw", code: "111-111", label: "KTW", zielTyp: "fahrzeug", zielId: "ktw", createdAt: FRUEHER, createdBy: "u1" }).run();
});
afterEach(() => t.schliessen());

describe("entferneAndereEinheiten", () => {
  it("lässt nur die Kopien, das Handlager und die Entnahmebox übrig", () => {
    const e = bereiteDemoVor(t.db, { fahrzeug: "rtw", namen: ["RTW 1", "RTW 2"] });
    const kopien = e.teams.map((x) => x.fahrzeugId);
    expect(entferneAndereEinheiten(t.sqlite, kopien)).toBe(3); // Original, KTW, Rucksack

    expect(t.db.select().from(lagerorte).all().filter((o) => o.typ === "fahrzeug").map((o) => o.id).sort()).toEqual([...kopien].sort());
    expect(zahl("select count(*) n from buchungen where lagerort_id in ('rtw', 'ktw')")).toBe(0);
    expect(zahl(`select sum(menge) n from buchungen where lagerort_id = '${HANDLAGER_ID}'`)).toBe(9);
    expect(zahl(`select sum(menge) n from buchungen where lagerort_id = '${kopien[0]}'`)).toBe(5);
    expect(zahl("select count(*) n from soll_positionen where fahrzeug_id = 'ktw'")).toBe(0);
    expect(zahl("select count(*) n from tokens where id = 't-ktw'")).toBe(0);
    expect(zahl("select count(*) n from tokens where aktiv = 1")).toBe(e.teams.length + e.orte.length);
    expect(t.sqlite.prepare("pragma foreign_key_check").all()).toEqual([]);
  });

  it("stellt die Löschsperre und die Fremdschlüssel wieder her", () => {
    const e = bereiteDemoVor(t.db, { fahrzeug: "rtw", namen: ["RTW 1"] });
    entferneAndereEinheiten(t.sqlite, e.teams.map((x) => x.fahrzeugId));
    expect(() => t.sqlite.prepare("delete from buchungen").run()).toThrow();
    expect(t.sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
  });
});
