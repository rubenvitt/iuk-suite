import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { hallenplan } from "../../_db/schema";
import { speichereTechnik, ladeAkte } from "../akte/daten";
import { loescheFahrzeug, setzeAktiv, speichereFahrzeug } from "../daten";
import { fahrzeugEingabe } from "../eingabe";
import { setzeEinsatz } from "../technik/daten";
import { testDb, type TestDb } from "../testDb";
import { hallenFahrzeuge, hallen, ladePlaene, setzeStellplatz, speicherePlan, standorte, stellplaetzeFuer } from "./daten";
import { auswahlgruppen, PLAN_RAND, passt, planEingabe, schneideZu, stelleAb, type PlanEingabe, type PlanTeil } from "./regeln";

const platz = (teil: Partial<PlanTeil> = {}): PlanTeil => ({ id: "p1", art: "platz", name: "Platz 1", x: 100, y: 100, breite: 400, laenge: 700, hoehe: 350, fahrzeugId: null, ...teil });
const eingabe = (teile: PlanTeil[], stand = 0, name = "Halle 1"): PlanEingabe => ({ standort: "Uelzen", name, stand, teile });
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
  it("die Fläche folgt den Teilen, auch aus dem Minus", () => {
    expect(schneideZu([platz({ x: -300, y: 40 }), platz({ x: 500, y: 90 })])).toMatchObject({
      breite: 1200 + 2 * PLAN_RAND, laenge: 750 + 2 * PLAN_RAND, teile: [{ x: PLAN_RAND, y: PLAN_RAND }, { x: 800 + PLAN_RAND, y: 50 + PLAN_RAND }],
    });
  });
  it("ein Fahrzeug zieht um statt doppelt zu stehen", () => {
    const teile = [platz({ fahrzeugId: "a" }), platz({ id: "p2" })];
    expect(stelleAb(teile, "p2", "a").map((t) => t.fahrzeugId)).toEqual([null, "a"]);
    expect(stelleAb(teile, "p1", null).map((t) => t.fahrzeugId)).toEqual([null, null]);
  });
});

describe("planEingabe", () => {
  const gueltig = (teile: unknown[]) => planEingabe.safeParse({ ...eingabe([]), teile }).success;
  it("lehnt Doppeltes und zu weit Verstreutes ab", () => {
    expect(gueltig([platz()])).toBe(true);
    expect(gueltig([platz(), platz()])).toBe(false);
    expect(gueltig([platz({ fahrzeugId: "a" }), platz({ id: "p2", fahrzeugId: "a" })])).toBe(false);
    expect(gueltig([platz(), platz({ id: "p2", x: 19900 })])).toBe(false);
    expect(gueltig([platz({ breite: 10 })])).toBe(false);
  });
  it("Höhe und Fahrzeug bleiben nur am Stellplatz", () => {
    expect(planEingabe.parse(eingabe([platz({ art: "raum", fahrzeugId: "a" })])).teile[0]).toMatchObject({ hoehe: null, fahrzeugId: null });
  });
  it("der Schriftlauf bleibt am Stellplatz und fällt an allem anderen weg", () => {
    expect(planEingabe.parse(eingabe([platz({ schrift: "hoch" })])).teile[0].schrift).toBe("hoch");
    expect(planEingabe.parse(eingabe([platz({ art: "raum", schrift: "hoch" })])).teile[0]).not.toHaveProperty("schrift");
    expect(gueltig([{ ...platz(), schrift: "schief" }])).toBe(false);
  });
});

describe("Speichern und Laden", () => {
  it("mehrere Hallen je Standort; der Stand verhindert stilles Überschreiben", () => {
    const db = testDb();
    const f = fahrzeug(db);
    fahrzeug(db, "21-83-1", "Bad Bevensen");
    expect(ladePlaene(db, "Uelzen")).toEqual([]);
    speicherePlan(db, "a", eingabe([platz({ fahrzeugId: f.id })]));
    expect(ladePlaene(db, "Uelzen")).toMatchObject([{ id: "a", name: "Halle 1", stand: 1, breite: 400 + 2 * PLAN_RAND, teile: [{ fahrzeugId: f.id }] }]);
    expect(() => speicherePlan(db, "a", eingabe([platz()]))).toThrow("inzwischen geändert");
    expect(() => speicherePlan(db, "b", eingabe([platz()]))).toThrow("So heißt hier schon eine Halle");
    // Dasselbe Fahrzeug in der zweiten Halle: es verlässt die erste, deren Stand zählt weiter.
    speicherePlan(db, "b", eingabe([platz({ fahrzeugId: f.id })], 0, "Halle 10"));
    speicherePlan(db, "c", eingabe([platz()], 0, "Halle 2"));
    expect(ladePlaene(db, "Uelzen").map((p) => [p.name, p.stand, p.teile[0].fahrzeugId])).toEqual([["Halle 1", 2, null], ["Halle 2", 1, null], ["Halle 10", 1, f.id]]);
    expect(standorte(db)).toEqual(["Bad Bevensen", "Uelzen"]);
    speicherePlan(db, "a", eingabe([], 2));
    expect(hallen(db).map((h) => h.id)).toEqual(["c", "b"]);
    expect(() => speicherePlan(db, "d", { ...eingabe([platz()]), standort: "Nirgendwo" })).toThrow("Diesen Standort gibt es nicht mehr");
    expect(() => speicherePlan(db, "b", { ...eingabe([platz()], 1), standort: "Bad Bevensen" })).toThrow("inzwischen geändert");
  });

  it("Stellplatz setzen: umziehen auch zwischen Hallen, verdrängen, freigeben; nie an einen fremden Standort", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const g = fahrzeug(db, "11-83-2");
    const fremd = fahrzeug(db, "21-83-1", "Bad Bevensen");
    speicherePlan(db, "a", eingabe([platz({ fahrzeugId: f.id }), platz({ id: "p2", fahrzeugId: g.id, laenge: 600 })]));
    speicherePlan(db, "b", eingabe([platz()], 0, "Halle 2"));
    const steht = () => ladePlaene(db, "Uelzen").map((p) => p.teile.map((t) => t.fahrzeugId));
    expect(setzeStellplatz(db, f.id, { planId: "b", platzId: "p1" })).toBe(true);
    expect(setzeStellplatz(db, f.id, { planId: "b", platzId: "p1" })).toBe(false);
    expect(steht()).toEqual([[null, g.id], [f.id]]);
    setzeStellplatz(db, f.id, { planId: "a", platzId: "p2" });
    expect(steht()).toEqual([[null, f.id], [null]]);
    speichereTechnik(db, g.id, { ...ladeAkte(db, g.id)!.technik, laengeCm: 695 });
    expect(stellplaetzeFuer(db, g.id)).toEqual([
      { planId: "a", halle: "Halle 1", platzId: "p1", name: "Platz 1", hier: false, belegt: null, zuGross: [] },
      { planId: "a", halle: "Halle 1", platzId: "p2", name: "Platz 1", hier: false, belegt: "RTW 11-83-1", zuGross: ["1,0 m zu lang"] },
      { planId: "b", halle: "Halle 2", platzId: "p1", name: "Platz 1", hier: false, belegt: null, zuGross: [] },
    ]);
    setzeStellplatz(db, f.id, null);
    expect(steht()).toEqual([[null, null], [null]]);
    expect(() => setzeStellplatz(db, fremd.id, { planId: "a", platzId: "p1" })).toThrow("Diesen Stellplatz gibt es nicht mehr");
    expect(() => setzeStellplatz(db, "weg", null)).toThrow();
  });

  it("ein Fahrzeug eines anderen Standorts bekommt keinen Platz, ein umgezogenes oder gelöschtes verliert ihn", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const g = fahrzeug(db, "11-83-2");
    const fremd = fahrzeug(db, "21-83-1", "Bad Bevensen");
    speicherePlan(db, "a", eingabe([platz({ fahrzeugId: f.id }), platz({ id: "p2", fahrzeugId: g.id }), platz({ id: "p3", fahrzeugId: fremd.id })]));
    const belegung = () => ladePlaene(db, "Uelzen")[0].teile.map((t) => t.fahrzeugId);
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
    db.insert(hallenplan).values({ id: "a", standort: "Uelzen", name: "Halle 1", breite: 1, laenge: 1, teile: "kaputt", stand: 4, geaendertAm: new Date() }).run();
    expect(ladePlaene(db, "Uelzen")[0]).toMatchObject({ stand: 4, teile: [] });
    speicherePlan(db, "a", eingabe([platz()], 4));
    expect(ladePlaene(db, "Uelzen")[0].teile).toHaveLength(1);
  });
});

describe("Migration 0011", () => {
  it("behält vorhandene Grundrisse als „Halle 1“ und ihre Audit-Trigger", () => {
    const sqlite = new Database(":memory:");
    for (const f of ["suite_audit_id", "suite_audit_now", "suite_audit_actor", "suite_audit_correlation"]) sqlite.function(f, () => "x");
    sqlite.function("suite_audit_reference", (x) => x);
    sqlite.exec("CREATE TABLE audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)");
    const laufe = (datei: string) => sqlite.exec(readFileSync(`src/app/m/fahrzeuge/_db/migrations/${datei}`, "utf8").replaceAll("--> statement-breakpoint", ""));
    laufe("0009_hallenplan.sql");
    const teile = JSON.stringify([platz({ fahrzeugId: "a" })]);
    sqlite.prepare("INSERT INTO hallenplan VALUES ('Uelzen', 2700, 1800, ?, 4, 1), ('Bad Bevensen', 900, 900, '[]', 1, 1)").run(teile);
    laufe("0011_mehrere_hallen.sql");
    const zeilen = sqlite.prepare("SELECT * FROM hallenplan ORDER BY standort").all() as { id: string }[];
    expect(zeilen).toMatchObject([{ standort: "Bad Bevensen", name: "Halle 1" }, { standort: "Uelzen", name: "Halle 1", breite: 2700, stand: 4, teile }]);
    expect(new Set(zeilen.map((z) => z.id)).size).toBe(2);
    sqlite.prepare("UPDATE hallenplan SET name = 'Süd' WHERE standort = 'Uelzen'").run();
    expect(sqlite.prepare("SELECT action, object_ref FROM audit_outbox WHERE action = 'update'").get()).toEqual({ action: "update", object_ref: zeilen[1].id });
  });
});
