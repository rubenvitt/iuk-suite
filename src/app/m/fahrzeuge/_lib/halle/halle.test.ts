import { describe, expect, it } from "vitest";
import { hallenplan } from "../../_db/schema";
import { speichereTechnik, ladeAkte } from "../akte/daten";
import { loescheFahrzeug, setzeAktiv, speichereFahrzeug } from "../daten";
import { fahrzeugEingabe } from "../eingabe";
import { setzeEinsatz } from "../technik/daten";
import { testDb, type TestDb } from "../testDb";
import { hallenFahrzeuge, ladePlan, speicherePlan, standorte, standorteMitPlan } from "./daten";
import { auswahlgruppen, drehe, klemme, mindestFlaeche, neuesTeil, passt, planEingabe, stelleAb, type PlanEingabe, type PlanTeil } from "./regeln";

const FLAECHE = { breite: 2700, laenge: 1800 };
const platz = (teil: Partial<PlanTeil> = {}): PlanTeil => ({ id: "p1", art: "platz", name: "Platz 1", x: 100, y: 100, breite: 400, laenge: 700, hoehe: 350, fahrzeugId: null, ...teil });
const eingabe = (teile: PlanTeil[], stand = 0): PlanEingabe => ({ stand, ...FLAECHE, teile });
const fahrzeug = (db: TestDb, kenner = "11-83-1", standort = "Uelzen") => speichereFahrzeug(db, null, fahrzeugEingabe.parse({
  art: "fahrzeug", typ: "RTW", funkrufname: `Rotkreuz ${kenner}`, funkkenner: kenner, kennzeichen: "", standort, bemerkung: "", aktiv: true,
}));

describe("passt", () => {
  const rtw = { laengeCm: 695, breiteCm: 230, hoeheCm: 285 };
  it("vergleicht die lange Seite mit der Länge, egal wie der Platz gedreht ist", () => {
    expect(passt(platz(), rtw)).toEqual({ zuGross: [], fehlt: false });
    expect(passt(platz({ breite: 700, laenge: 400 }), rtw)).toEqual({ zuGross: [], fehlt: false });
  });
  it("nennt den Überstand, aufgerundet auf 10 cm", () => {
    expect(passt(platz({ laenge: 655, breite: 229, hoehe: 280 }), rtw).zuGross).toEqual(["0,4 m zu lang", "0,1 m zu breit", "0,1 m zu hoch"]);
  });
  it("fehlende Maße: nur, was der Platz auch vorgibt", () => {
    expect(passt(platz(), { ...rtw, hoeheCm: null })).toEqual({ zuGross: [], fehlt: true });
    expect(passt(platz({ hoehe: null }), { ...rtw, hoeheCm: null })).toEqual({ zuGross: [], fehlt: false });
  });
  it("die Auswahl führt gesondert, was nicht passt; ein bekannter Überstand schlägt fehlende Maße", () => {
    const f = (id: string, masse: typeof rtw | { laengeCm: number | null; breiteCm: number | null; hoeheCm: number | null }) =>
      ({ id, titel: id, aktiv: true, masse, einsatz: { status: "einsatzbereit" as const, text: null, seit: null }, meldungen: [] });
    const leer = { laengeCm: null, breiteCm: null, hoeheCm: null };
    expect(auswahlgruppen(platz(), [f("GW", { ...leer, laengeCm: 740 }), f("RTW", rtw), f("ELW", leer)])).toEqual([
      { titel: "Passt", fahrzeuge: [{ id: "RTW", text: "RTW" }] },
      { titel: "Passt nicht", fahrzeuge: [{ id: "GW", text: "GW · 0,4 m zu lang" }] },
      { titel: "Maße fehlen", fahrzeuge: [{ id: "ELW", text: "ELW" }] },
    ]);
  });
});

describe("Teile", () => {
  it("bleiben auf der Fläche, auch gedreht", () => {
    expect(klemme(platz({ x: 2600, y: -50 }), FLAECHE)).toMatchObject({ x: 2300, y: 0 });
    expect(klemme(platz({ breite: 9000, laenge: 1 }), FLAECHE)).toMatchObject({ x: 0, breite: 2700, laenge: 20 });
    expect(drehe(platz({ x: 2300 }), FLAECHE)).toMatchObject({ x: 2000, breite: 700, laenge: 400 });
  });
  it("neue Namen zählen weiter und treffen keinen vergebenen", () => {
    expect(neuesTeil("n", "platz", [platz({ name: "Platz 2" })], FLAECHE)).toMatchObject({ name: "Platz 3", x: 1150, y: 550 });
    expect(mindestFlaeche([platz({ x: 1000 })])).toEqual({ breite: 1400, laenge: 800 });
  });
  it("ein Fahrzeug zieht um statt doppelt zu stehen", () => {
    const teile = [platz({ fahrzeugId: "a" }), platz({ id: "p2" })];
    expect(stelleAb(teile, "p2", "a").map((t) => t.fahrzeugId)).toEqual([null, "a"]);
    expect(stelleAb(teile, "p1", null).map((t) => t.fahrzeugId)).toEqual([null, null]);
  });
});

describe("planEingabe", () => {
  const gueltig = (teile: unknown[]) => planEingabe.safeParse({ stand: 0, ...FLAECHE, teile }).success;
  it("lehnt Doppeltes und Teile außerhalb ab", () => {
    expect(gueltig([platz()])).toBe(true);
    expect(gueltig([platz(), platz()])).toBe(false);
    expect(gueltig([platz({ fahrzeugId: "a" }), platz({ id: "p2", fahrzeugId: "a" })])).toBe(false);
    expect(gueltig([platz({ x: 2500 })])).toBe(false);
    expect(gueltig([platz({ breite: 10 })])).toBe(false);
  });
  it("Höhe und Fahrzeug bleiben nur am Stellplatz", () => {
    expect(planEingabe.parse(eingabe([platz({ art: "raum", fahrzeugId: "a" })])).teile[0]).toMatchObject({ hoehe: null, fahrzeugId: null });
  });
});

describe("Speichern und Laden", () => {
  it("je Standort ein Plan; der Stand verhindert stilles Überschreiben", () => {
    const db = testDb();
    const f = fahrzeug(db);
    fahrzeug(db, "21-83-1", "Bad Bevensen");
    expect(ladePlan(db, "Uelzen")).toMatchObject({ stand: 0, teile: [] });
    speicherePlan(db, "Uelzen", eingabe([platz({ fahrzeugId: f.id })]));
    expect(ladePlan(db, "Uelzen")).toMatchObject({ stand: 1, teile: [{ fahrzeugId: f.id }] });
    expect(() => speicherePlan(db, "Uelzen", eingabe([platz()]))).toThrow("inzwischen geändert");
    expect(standorte(db)).toEqual(["Bad Bevensen", "Uelzen"]);
    expect(standorteMitPlan(db)).toEqual(["Uelzen"]);
    speicherePlan(db, "Uelzen", eingabe([], 1));
    expect(standorteMitPlan(db)).toEqual([]);
    expect(() => speicherePlan(db, "Nirgendwo", eingabe([platz()]))).toThrow("Diesen Standort gibt es nicht mehr");
  });

  it("ein Fahrzeug eines anderen Standorts bekommt keinen Platz, ein umgezogenes oder gelöschtes verliert ihn", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const g = fahrzeug(db, "11-83-2");
    const fremd = fahrzeug(db, "21-83-1", "Bad Bevensen");
    speicherePlan(db, "Uelzen", eingabe([platz({ fahrzeugId: f.id }), platz({ id: "p2", fahrzeugId: g.id }), platz({ id: "p3", fahrzeugId: fremd.id })]));
    const belegung = () => ladePlan(db, "Uelzen").teile.map((t) => t.fahrzeugId);
    expect(belegung()).toEqual([f.id, g.id, null]);
    speichereFahrzeug(db, f.id, fahrzeugEingabe.parse({ art: "fahrzeug", typ: "RTW", funkrufname: "Rotkreuz 11-83-1", funkkenner: "11-83-1", kennzeichen: "", standort: "Bad Bevensen", bemerkung: "", aktiv: true }));
    setzeAktiv(db, g.id, false);
    expect(belegung()).toEqual([null, g.id, null]);
    loescheFahrzeug(db, g.id);
    expect(belegung()).toEqual([null, null, null]);
  });

  it("die Fahrzeuge tragen Maße, Einsatzbereitschaft und Dienst", () => {
    const db = testDb();
    const f = fahrzeug(db);
    speichereTechnik(db, f.id, { ...ladeAkte(db, f.id)!.technik, laengeCm: 695 });
    setzeEinsatz(db, f.id, { status: "ungeklaert", text: "Bremse?", name: "Alex", bestaetigt: false });
    expect(hallenFahrzeuge(db, "Uelzen")).toEqual([expect.objectContaining({ id: f.id, titel: "RTW 11-83-1", aktiv: true, masse: { laengeCm: 695, breiteCm: null, hoeheCm: null }, einsatz: expect.objectContaining({ status: "ungeklaert" }) })]);
    expect(hallenFahrzeuge(db, "Bad Bevensen")).toEqual([]);
  });

  it("eine kaputte Zeile ist ein leerer Grundriss, der sich überschreiben lässt", () => {
    const db = testDb();
    fahrzeug(db);
    db.insert(hallenplan).values({ standort: "Uelzen", ...FLAECHE, teile: "kaputt", stand: 4, geaendertAm: new Date() }).run();
    expect(ladePlan(db, "Uelzen")).toMatchObject({ stand: 4, teile: [] });
    speicherePlan(db, "Uelzen", eingabe([platz()], 4));
    expect(ladePlan(db, "Uelzen").teile).toHaveLength(1);
  });
});
