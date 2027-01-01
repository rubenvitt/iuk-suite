import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { artikel, buchungen, chargen, lagerorte, newId } from "../../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../../_db/testdb";
import { dynamic, verbrauchDaten } from "./page";

let t: TestDb;

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-seite-verbrauch-");
  t.db.insert(lagerorte).values({
    id: "rtw-1", name: "RTW 1", typ: "fahrzeug", kennung: "1/83-1", aktiv: true, einheitenart: "fahrzeug",
  }).run();
  t.db.insert(artikel).values({
    id: "a1", name: "Kompressen", einheit: "Stk.", fach: "A1", mindestbestand: 0, aktiv: true,
    createdAt: new Date("2026-01-01T00:00:00Z"), packungEinheit: "Pkg.", packungMenge: 5,
  }).run();
  t.db.insert(chargen).values({
    id: "c1", artikelId: "a1", chargenNr: "CH1", verfall: "2027-12", createdAt: new Date("2026-01-01T00:00:00Z"),
  }).run();
  t.db.insert(buchungen).values({
    id: newId(), ts: new Date("2026-12-13T09:00:00Z"), typ: "korrektur", artikelId: "a1", chargeId: "c1",
    lagerortId: "rtw-1", menge: -7, quelleTyp: "system", quelleId: "system", referenz: "check:k1", kommentar: null,
  }).run();
});

afterEach(() => t.schliessen());

describe("Verbrauch-Seite", () => {
  it("rendert dynamisch", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("liefert den Verbrauch im Zeitraum am gewählten Ort", () => {
    const d = verbrauchDaten(t.db, { ort: "rtw-1", von: "2026-12-12", bis: "2026-12-13" });
    expect(d.ort).toBe("rtw-1");
    expect(d.orte.map((o) => o.wert)).toContain("rtw-1");
    expect(d.zeilen).toEqual([{
      id: "rtw-1|a1", ortLabel: "RTW 1 · Fahrzeug · 1/83-1", art: "einheit",
      artikelName: "Kompressen", einheit: "Stk.", packung: { einheit: "Pkg.", menge: 5 }, menge: 7,
    }]);
  });

  it("lässt einen unbekannten Ort und ein kaputtes Datum fallen und sagt es beim Datum", () => {
    const d = verbrauchDaten(t.db, { ort: "gibt-es-nicht", von: "2026-02-31" });
    expect(d.ort).toBe("");
    expect(d.von).toBe("");
    expect(d.hinweise).toHaveLength(1);
    expect(d.zeilen).toHaveLength(1);
  });

  it("schließt einen Tag nach dem Zeitraum aus", () => {
    expect(verbrauchDaten(t.db, { von: "2026-12-14" }).zeilen).toEqual([]);
  });
});
