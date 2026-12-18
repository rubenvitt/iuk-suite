import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { artikel, buchungen, chargen, lagerorte, newId } from "../../_db/schema";
import { HANDLAGER_ID } from "../konstanten";
import { mengeText } from "../verbrauchExport";
import { verbrauchImZeitraum } from "./verbrauch";

const T = (iso: string) => new Date(iso);
let t: TestDb;

type Typ = "zugang" | "entnahme" | "korrektur" | "umlagerung";

function buche(ts: string, typ: Typ, menge: number, p: {
  ort?: string; artikelId?: string; referenz?: string | null;
} = {}) {
  const artikelId = p.artikelId ?? "a1";
  t.db.insert(buchungen).values({
    id: newId(), ts: T(ts), typ, artikelId, chargeId: artikelId === "a1" ? "c1" : "c2",
    lagerortId: p.ort ?? HANDLAGER_ID, menge, quelleTyp: "system", quelleId: "system",
    referenz: p.referenz ?? null, kommentar: null,
  }).run();
}

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-lp-verbrauch-");
  t.db.insert(artikel).values([
    { id: "a1", name: "Kompressen", einheit: "Stk.", fach: "A1", mindestbestand: 0, aktiv: true,
      createdAt: T("2026-01-01T00:00:00Z"), packungEinheit: "Pkg.", packungMenge: 5 },
    { id: "a2", name: "NaCl 500 ml", einheit: "Fl.", fach: "B2", mindestbestand: 0, aktiv: true,
      createdAt: T("2026-01-01T00:00:00Z") },
  ]).run();
  t.db.insert(chargen).values([
    { id: "c1", artikelId: "a1", chargenNr: "CH1", verfall: "2027-12", createdAt: T("2026-01-01T00:00:00Z") },
    { id: "c2", artikelId: "a2", chargenNr: "CH2", verfall: "2027-08", createdAt: T("2026-01-01T00:00:00Z") },
  ]).run();
  t.db.insert(lagerorte).values([
    { id: "rtw", name: "RTW 1", typ: "fahrzeug", einheitenart: "fahrzeug", kennung: "1/83-1" },
    { id: "ktw", name: "KTW 2", typ: "fahrzeug", einheitenart: "fahrzeug", kennung: null },
  ]).run();
  t.db.transaction(() => {
    buche("2026-12-01T08:00:00Z", "zugang", 100);
    // Umlagerung Handlager -> RTW: kein Verbrauch.
    buche("2026-12-02T08:00:00Z", "umlagerung", -40, { referenz: "entnahme-ziel:rtw" });
    buche("2026-12-02T08:00:00Z", "umlagerung", 40, { ort: "rtw", referenz: "entnahme-ziel:rtw" });
    // Einsatz am 12.12., Check danach am 13.12.: 12 Kompressen und 2 Flaschen fehlen am RTW.
    buche("2026-12-13T09:00:00Z", "korrektur", -12, { ort: "rtw", referenz: "check:k1" });
    buche("2026-12-13T09:00:00Z", "korrektur", -2, { ort: "rtw", artikelId: "a2", referenz: "check:k1" });
    // Positiver Abgleich am KTW: kein negativer Verbrauch.
    buche("2026-12-13T10:00:00Z", "korrektur", 3, { ort: "ktw", referenz: "check:k2" });
    // Entnahme am Regal ohne Ziel.
    buche("2026-12-14T09:00:00Z", "entnahme", -4);
    // Aussonderung zählt nicht.
    buche("2026-12-14T09:00:00Z", "korrektur", -5, { referenz: "aussondern:x" });
    // Ein späterer Check außerhalb des Zeitraums.
    buche("2026-12-20T09:00:00Z", "korrektur", -1, { ort: "rtw", referenz: "check:k3" });
  });
});
afterEach(() => t.schliessen());

describe("verbrauchImZeitraum", () => {
  it("zählt Check-Fehlmenge an Einheiten und Regal-Entnahmen, sonst nichts", () => {
    const z = verbrauchImZeitraum(t.db, { von: T("2026-12-12T00:00:00Z"), bis: T("2026-12-15T00:00:00Z") });
    expect(z.map((r) => [r.ortId, r.artikelName, r.art, r.menge])).toEqual([
      ["rtw", "Kompressen", "einheit", 12],
      ["rtw", "NaCl 500 ml", "einheit", 2],
      [HANDLAGER_ID, "Kompressen", "regal", 4],
    ]);
    expect(z[0].packung).toEqual({ einheit: "Pkg.", menge: 5 });
  });

  it("grenzt auf einen Ort ein", () => {
    const z = verbrauchImZeitraum(t.db, { lagerortId: "rtw" });
    expect(z.map((r) => [r.artikelName, r.menge])).toEqual([["Kompressen", 13], ["NaCl 500 ml", 2]]);
  });

  it("zieht eine Gegenbuchung vom Original ab", () => {
    buche("2026-12-14T10:00:00Z", "entnahme", 4, { referenz: "storno:x" });
    const z = verbrauchImZeitraum(t.db, { von: T("2026-12-14T00:00:00Z"), bis: T("2026-12-15T00:00:00Z") });
    expect(z).toEqual([]);
  });
});

describe("mengeText", () => {
  it.each([
    [12, { einheit: "Pkg.", menge: 5 }, "12 Stk. (2 Pkg. + 2)"],
    [10, { einheit: "Pkg.", menge: 5 }, "10 Stk. (2 Pkg.)"],
    [3, { einheit: "Pkg.", menge: 5 }, "3 Stk."],
    [7, null, "7 Stk."],
  ] as const)("%i mit %o -> %s", (menge, packung, erwartet) => {
    expect(mengeText({ menge, einheit: "Stk.", packung })).toBe(erwartet);
  });
});
