import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { artikel, buchungen, chargen, checks, lagerorte, plomben, sollPositionen } from "../../_db/schema";
import { kurzcheckVorlage, letzteEntnahmeJeArtikel, letzteZaehlungJePosition } from "./kurzcheck";
import { plombenNummerNorm } from "./plomben";

let t: TestDb;
const TAG = 86_400_000;
const jetzt = new Date("2026-10-17T10:00:00Z");
const vor = (tage: number) => new Date(jetzt.getTime() - tage * TAG);

beforeEach(() => {
  t = migrierteTestDb();
  t.db.insert(lagerorte).values([
    { id: "fz", name: "KTW", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug" },
  ]).run();
  t.db.insert(artikel).values(["a", "b", "c", "d"].map((id) => ({
    id, name: id, einheit: "Stk", fach: "X", mindestbestand: 0, aktiv: true, createdAt: jetzt,
  }))).run();
  t.db.insert(sollPositionen).values([
    { id: "p-a", fahrzeugId: "fz", fachLabel: "Fach 1", sort: 1, artikelId: "a", soll: 1, entfernt: false },
    { id: "p-b", fahrzeugId: "fz", fachLabel: "Fach 1", sort: 2, artikelId: "b", soll: 1, entfernt: false },
    { id: "p-c", fahrzeugId: "fz", fachLabel: "Koffer", sort: 1, artikelId: "c", soll: 1, entfernt: false },
    { id: "p-d", fahrzeugId: "fz", fachLabel: "Koffer", sort: 2, artikelId: "d", soll: 1, entfernt: false },
  ]).run();
});

afterEach(() => t.schliessen());

const check = (id: string, am: Date, ids: string[], art?: "kurz") =>
  t.db.insert(checks).values({
    id, fahrzeugId: "fz", quelleTyp: "system", quelleId: "t", startedAt: am, completedAt: am,
    ergebnis: JSON.stringify({
      version: 2, art, artikel: [], geraete: [], flaschen: [], verfall: [],
      positionen: ids.map((sollPositionId) => ({ sollPositionId, artikelId: "x" })),
    }),
  }).run();

describe("letzteZaehlungJePosition", () => {
  it("nimmt je Position den JUENGSTEN Check, der sie gezaehlt hat", () => {
    check("c1", vor(40), ["p-a", "p-b"]);
    check("c2", vor(5), ["p-a"], "kurz");
    const s = letzteZaehlungJePosition(t.db, "fz");
    expect(s.get("p-a")).toEqual(vor(5));
    expect(s.get("p-b")).toEqual(vor(40));
    expect(s.has("p-c")).toBe(false);
  });
});

describe("letzteEntnahmeJeArtikel", () => {
  it("kennt nur Entnahmen AUS dieser Einheit", () => {
    t.db.insert(chargen).values({ id: "ch", artikelId: "a", chargenNr: "1", verfall: "2099-12", createdAt: jetzt }).run();
    t.db.insert(buchungen).values([
      { id: "b1", ts: vor(3), typ: "entnahme", artikelId: "a", chargeId: "ch", lagerortId: "fz", menge: -1, quelleTyp: "system", quelleId: "t" },
      { id: "b2", ts: vor(1), typ: "zugang", artikelId: "a", chargeId: "ch", lagerortId: "fz", menge: 1, quelleTyp: "system", quelleId: "t" },
    ]).run();
    expect(letzteEntnahmeJeArtikel(t.db, "fz").get("a")).toEqual(vor(3));
  });
});

describe("kurzcheckVorlage", () => {
  const soll = [
    { id: "p-a", artikelId: "a", fachLabel: "Fach 1" },
    { id: "p-b", artikelId: "b", fachLabel: "Fach 1" },
    { id: "p-c", artikelId: "c", fachLabel: "Koffer" },
    { id: "p-d", artikelId: "d", fachLabel: "Koffer" },
  ];

  /*
   * IDA-457: EINE PLOMBE DECKT NICHTS AB. Sie steht in einem Fach, aber was daneben liegt, ist nicht
   * verplombt — die Stichprobe sieht Plomben deshalb gar nicht mehr.
   */
  it("zieht auch aus einem Fach, dessen Plombe steht, und zaehlt es nicht als abgedeckt", () => {
    t.db.insert(plomben).values({
      id: "pl", lagerortId: "fz", bezeichnung: "Medizinkoffer", fachLabel: "Koffer",
      nummer: "1", gesetztAt: vor(2), createdAt: jetzt,
    }).run();
    check("c1", vor(2), ["p-a"]);
    const v = kurzcheckVorlage(t.db, { fahrzeugId: "fz", soll, letzterCheckId: "c1", now: jetzt });
    // p-b, p-c und p-d wurden nie gezaehlt: alle drei sind dran, Plombe hin oder her.
    expect(v.auswahl.map((x) => x.id)).toEqual(expect.arrayContaining(["p-b", "p-c", "p-d"]));
    expect(v.auswahl.find((x) => x.id === "p-d")?.grund).toBe("nie");
    expect(v.auswahl.find((x) => x.id === "p-c")?.grund).toBe("nie");
    // Abgedeckt ist nur, was wirklich gezaehlt wurde (p-a).
    expect(v.abgedeckt).toBe(1);
    expect(v.gesamt).toBe(4);
    expect("versiegelt" in v).toBe(false);
  });

  it("zieht jede Position eines gezogenen Artikels mit", () => {
    t.db.insert(sollPositionen).values(
      { id: "p-c2", fahrzeugId: "fz", fachLabel: "Fach 1", sort: 3, artikelId: "c", soll: 1, entfernt: false },
    ).run();
    check("c1", vor(1), ["p-a", "p-b", "p-d", "p-c2"]);
    const v = kurzcheckVorlage(t.db, {
      fahrzeugId: "fz", soll: [...soll, { id: "p-c2", artikelId: "c", fachLabel: "Fach 1" }],
      letzterCheckId: "c1", now: jetzt,
    });
    const ids = v.auswahl.map((x) => x.id);
    // p-c wurde nie gezaehlt und ist dran; p-c2 traegt denselben Artikel und kommt mit.
    expect(ids).toContain("p-c");
    expect(ids).toContain("p-c2");
  });
});

describe("kurzcheckVorlage — Pflichtkern (IDA-223)", () => {
  it("nimmt „immer zaehlen“ auch frisch gezaehlt mit — auch neben einer stehenden Plombe (IDA-457)", () => {
    t.db.insert(plomben).values({
      id: "pl", lagerortId: "fz", bezeichnung: "Medizinkoffer", fachLabel: "Koffer",
      nummer: "1", gesetztAt: vor(2), createdAt: jetzt,
    }).run();
    check("c1", vor(1), ["p-a", "p-b", "p-c", "p-d"]);
    const v = kurzcheckVorlage(t.db, {
      fahrzeugId: "fz",
      soll: [
        { id: "p-a", artikelId: "a", fachLabel: "Fach 1", immerZaehlen: true },
        { id: "p-b", artikelId: "b", fachLabel: "Fach 1" },
        { id: "p-c", artikelId: "c", fachLabel: "Koffer", immerZaehlen: true },
        { id: "p-d", artikelId: "d", fachLabel: "Koffer" },
      ],
      letzterCheckId: "c1", now: jetzt,
    });
    expect(v.auswahl.find((x) => x.id === "p-a")?.grund).toBe("pflicht");
    expect(v.auswahl.find((x) => x.id === "p-c")?.grund).toBe("pflicht");
  });
});

describe("plombenNummerNorm", () => {
  it("ignoriert Leerraum, Trennzeichen und Gross-/Kleinschreibung", () => {
    expect(plombenNummerNorm(" ab 12-34.5 ")).toBe(plombenNummerNorm("AB12345"));
  });
});

describe("kurzcheckVorlage mit BZ-Geräten (IDA-433)", () => {
  const soll = [
    { id: "p-a", artikelId: "a", fachLabel: "Fach 1" },
    { id: "p-c", artikelId: "c", fachLabel: "Koffer" },
  ];
  const bz = [
    { id: "g1", fachLabel: "Koffer" },
    { id: "g2", fachLabel: null },
  ];
  const checkMitBz = (id: string, am: Date, bzIds: string[]) =>
    t.db.insert(checks).values({
      id, fahrzeugId: "fz", quelleTyp: "system", quelleId: "t", startedAt: am, completedAt: am,
      ergebnis: JSON.stringify({
        version: 2, artikel: [], geraete: [], flaschen: [], verfall: [], positionen: [],
        bzGeraete: bzIds.map((bzGeraetId) => ({ bzGeraetId, vorhanden: true })),
      }),
    }).run();

  it("zieht ein nie geprüftes BZ-Gerät aus der Garantie und zählt es mit", () => {
    const v = kurzcheckVorlage(t.db, {
      fahrzeugId: "fz", soll, bz, letzterCheckId: null, now: jetzt,
    });
    expect(v.gesamt).toBe(4);
    expect(v.auswahl.filter((x) => x.id.startsWith("bz:")).map((x) => [x.id, x.grund]).sort())
      .toEqual([["bz:g1", "nie"], ["bz:g2", "nie"]]);
  });

  it("merkt sich die letzte Prüfung je BZ-Gerät aus dem Check-Nachweis", () => {
    checkMitBz("c1", vor(3), ["g1"]);
    expect(letzteZaehlungJePosition(t.db, "fz").get("bz:g1")).toEqual(vor(3));
    const v = kurzcheckVorlage(t.db, {
      fahrzeugId: "fz", soll, bz, letzterCheckId: "c1", now: jetzt,
    });
    // g1 ist frisch geprüft und zählt als abgedeckt; g2 nie.
    expect(v.abgedeckt).toBe(1);
  });

  it("zieht ein BZ-Gerät auch aus einem Fach, dessen Plombe steht (IDA-457)", () => {
    t.db.insert(plomben).values({
      id: "pl", lagerortId: "fz", bezeichnung: "Medizinkoffer", fachLabel: "Koffer",
      nummer: "1", gesetztAt: vor(2), createdAt: jetzt,
    }).run();
    const v = kurzcheckVorlage(t.db, { fahrzeugId: "fz", soll, bz, letzterCheckId: null, now: jetzt });
    expect(v.auswahl.map((x) => x.id)).toContain("bz:g1");
    expect(v.auswahl.map((x) => x.id)).toContain("bz:g2");
  });
});

describe("kurzcheckVorlage — Geräte (IDA-447)", () => {
  const geraeteCheck = (id: string, am: Date, geraetIds: string[]) =>
    t.db.insert(checks).values({
      id, fahrzeugId: "fz", quelleTyp: "system", quelleId: "t", startedAt: am, completedAt: am,
      ergebnis: JSON.stringify({
        version: 2, art: "kurz", positionen: [], artikel: [], flaschen: [], verfall: [],
        geraete: geraetIds.map((geraetId) => ({ geraetId, vorhanden: true, zustand: "In Ordnung" })),
      }),
    }).run();
  const geraet = (id: string, immerPruefen = false, fachLabel: string | null = "Heck") =>
    ({ id, fachLabel, immerPruefen });

  it("nimmt die Pflichtgeräte und die vier, die am längsten nicht geprüft wurden", () => {
    geraeteCheck("g1", vor(30), ["aed", "a", "b", "c", "d", "e", "f"]);
    geraeteCheck("g2", vor(3), ["aed", "a", "b"]);
    const v = kurzcheckVorlage(t.db, {
      fahrzeugId: "fz", soll: [], letzterCheckId: "g2", now: jetzt,
      geraete: [geraet("aed", true), ...["a", "b", "c", "d", "e", "f", "neu"].map((id) => geraet(id))],
    });
    expect(v.geraete.find((g) => g.id === "aed")).toEqual({ id: "aed", grund: "pflicht", tage: 3 });
    const wechsel = v.geraete.filter((g) => g.grund !== "pflicht");
    expect(wechsel).toHaveLength(4);
    // „neu“ war nie dran, c–f seit 30 Tagen; a und b sind gerade geprüft und warten.
    expect(wechsel[0]).toEqual({ id: "neu", grund: "nie", tage: null });
    expect(wechsel.some((g) => g.id === "a" || g.id === "b")).toBe(false);
    expect(v.geraeteGesamt).toBe(8);
  });

  it("zieht Geräte auch aus einem Fach, dessen Plombe steht (IDA-457)", () => {
    t.db.insert(plomben).values({
      id: "pl", lagerortId: "fz", bezeichnung: "Rucksack", fachLabel: "Rucksack",
      nummer: "1", gesetztAt: vor(2), createdAt: jetzt,
    }).run();
    const v = kurzcheckVorlage(t.db, {
      fahrzeugId: "fz", soll: [], letzterCheckId: null, now: jetzt,
      geraete: [geraet("aed", true, "Rucksack"), geraet("lampe", false, "Rucksack"), geraet("c3", true, "Heck")],
    });
    expect(v.geraete.map((g) => g.id).sort()).toEqual(["aed", "c3", "lampe"]);
    expect(v.geraeteGesamt).toBe(3);
  });

  it("zählt nur Prüfungen an DIESER Einheit", () => {
    t.db.insert(lagerorte).values({ id: "fz2", name: "RTW", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug" }).run();
    t.db.insert(checks).values({
      id: "fremd", fahrzeugId: "fz2", quelleTyp: "system", quelleId: "t", startedAt: vor(1), completedAt: vor(1),
      ergebnis: JSON.stringify({ version: 2, positionen: [], artikel: [], flaschen: [], verfall: [],
        geraete: [{ geraetId: "a", vorhanden: true, zustand: "In Ordnung" }] }),
    }).run();
    const v = kurzcheckVorlage(t.db, {
      fahrzeugId: "fz", soll: [], letzterCheckId: null, now: jetzt, geraete: [geraet("a")],
    });
    expect(v.geraete).toEqual([{ id: "a", grund: "nie", tage: null }]);
  });
});
