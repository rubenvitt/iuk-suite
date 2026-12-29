import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import {
  artikel, auditOutbox, buchungen, chargen, checks, geraete, lagerorte, o2Flaschen,
  o2Messungen, plomben, sollPositionen, tokens,
} from "../../_db/schema";
import { reichweiteAus, VOLLE_REICHWEITE } from "../helferBereich";
import { ENTNAHMEBOX_ID, HANDLAGER_ID } from "../konstanten";
import { bestandJeArtikelAnOrt, restJeChargeAnOrt } from "../lesepfade/bestand";
import { ortcodeZielPfad } from "../ortZiel";
import { fahrzeugBindungAus } from "../tokenZiel";
import { bereiteDemoVor, DEMO_ANFANG_REFERENZ } from "./vorbereiten";

let t: TestDb;
const FRUEHER = new Date("2026-11-01T10:00:00Z");

function buche(artikelId: string, chargeId: string, lagerortId: string, menge: number) {
  t.db.insert(buchungen).values({
    id: `b-${artikelId}-${chargeId}-${lagerortId}-${menge}`, ts: FRUEHER, typ: "zugang",
    artikelId, chargeId, lagerortId, menge, quelleTyp: "oidc", quelleId: "u1",
  }).run();
}

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-demo-");
  const { db } = t;
  db.insert(lagerorte).values([
    { id: "rtw", name: "RTW 1", typ: "fahrzeug", kennung: "RTW1", einheitenart: "fahrzeug", stammId: "stamm-1" },
    { id: "s1", name: "Schrank 1", typ: "lager", parentId: HANDLAGER_ID },
    { id: "s2", name: "Schrank alt", typ: "lager", parentId: HANDLAGER_ID, aktiv: false },
  ]).run();
  for (const id of ["a1", "a2", "a3", "a4"]) {
    db.insert(artikel).values({ id, name: id, einheit: "Stk.", fach: "F", createdAt: FRUEHER }).run();
    db.insert(chargen).values({ id: `c-${id}`, artikelId: id, chargenNr: "L1", verfall: "2028-01", createdAt: FRUEHER }).run();
  }
  db.insert(chargen).values({ id: "c-a2-neu", artikelId: "a2", chargenNr: "L2", verfall: "2029-01", createdAt: FRUEHER }).run();
  db.insert(sollPositionen).values([
    { id: "sp1", fahrzeugId: "rtw", fachLabel: "Fach 1", artikelId: "a1", soll: 5 },
    { id: "sp2", fahrzeugId: "rtw", fachLabel: "Fach 2", artikelId: "a2", soll: 4, sort: 1 },
  ]).run();
  buche("a1", "c-a1", "rtw", 5);
  buche("a2", "c-a2", "rtw", 1);
  buche("a2", "c-a2-neu", "rtw", 2);
  // a3: Bestand 0 (rein und raus), a4: negativ.
  buche("a3", "c-a3", "rtw", 2);
  buche("a3", "c-a3", "rtw", -2);
  buche("a4", "c-a4", "rtw", -1);
  buche("a1", "c-a1", "s1", 20);
  db.insert(plomben).values({ id: "p1", lagerortId: "rtw", bezeichnung: "Notfallrucksack", nummer: "0815", createdAt: FRUEHER }).run();
  db.insert(geraete).values({ id: "g1", typ: "medizin", barcode: "BC-1", name: "Pulsoxy", lagerortId: "rtw", createdAt: FRUEHER }).run();
  db.insert(o2Flaschen).values({ id: "o1", name: "O2 2 l", lagerortId: "rtw", createdAt: FRUEHER }).run();
  db.insert(o2Messungen).values({ id: "m1", flascheId: "o1", ts: FRUEHER, druckBar: 180, quelleTyp: "oidc", quelleId: "u1" }).run();
  db.insert(checks).values({ id: "ch1", fahrzeugId: "rtw", quelleTyp: "oidc", quelleId: "u1", startedAt: FRUEHER, completedAt: FRUEHER, ergebnis: "{}" }).run();
  db.insert(tokens).values({ id: "t-alt", code: "111-111", label: "Kärtchen RTW", ortId: "rtw", zielTyp: "fahrzeug", zielId: "rtw", createdAt: FRUEHER, createdBy: "u1" }).run();
});
afterEach(() => t.schliessen());

const orteAnzahl = () => t.db.select().from(lagerorte).all().length;

describe("bereiteDemoVor", () => {
  it("klont das Fahrzeug je Team mit Soll, Bestand, Plombe, Gerät, Flasche und Historie", () => {
    const e = bereiteDemoVor(t.db, { fahrzeug: "RTW1", namen: ["RTW A", "RTW B"] });
    expect(e.original).toEqual({ id: "rtw", name: "RTW 1" });
    expect(e.teams.map((x) => x.name)).toEqual(["RTW A", "RTW B"]);
    const soll = (id: string) => t.db.select().from(sollPositionen).where(eq(sollPositionen.fahrzeugId, id)).all()
      .map((s) => ({ ...s, id: "", fahrzeugId: "" }));
    for (const team of e.teams) {
      const ort = t.db.select().from(lagerorte).where(eq(lagerorte.id, team.fahrzeugId)).get()!;
      expect(ort).toMatchObject({
        typ: "fahrzeug", kennung: "RTW1", aktiv: true, einheitenart: "fahrzeug", stammId: null,
      });
      expect(soll(team.fahrzeugId)).toEqual(soll("rtw"));
      expect(bestandJeArtikelAnOrt(t.db, team.fahrzeugId).get("a1")).toBe(5);
      expect(bestandJeArtikelAnOrt(t.db, team.fahrzeugId).get("a2")).toBe(3);
      expect(restJeChargeAnOrt(t.db, team.fahrzeugId).get("c-a2-neu")).toBe(2);
      expect(t.db.select().from(plomben).where(eq(plomben.lagerortId, team.fahrzeugId)).all())
        .toMatchObject([{ bezeichnung: "Notfallrucksack", nummer: "0815" }]);
      expect(t.db.select().from(geraete).where(eq(geraete.lagerortId, team.fahrzeugId)).all())
        .toMatchObject([{ name: "Pulsoxy", barcode: null }]);
      const flaschen = t.db.select().from(o2Flaschen).where(eq(o2Flaschen.lagerortId, team.fahrzeugId)).all();
      expect(flaschen).toHaveLength(1);
      expect(t.db.select().from(o2Messungen).where(eq(o2Messungen.flascheId, flaschen[0].id)).all())
        .toMatchObject([{ druckBar: 180 }]);
      expect(t.db.select().from(checks).where(eq(checks.fahrzeugId, team.fahrzeugId)).all())
        .toMatchObject([{ completedAt: FRUEHER }]);
    }
  });

  it("klont Unterorte des Fahrzeugs mit ihrem Bestand unter die Kopie", () => {
    t.db.insert(lagerorte).values({ id: "rtw-fach", name: "Schublade", typ: "lager", parentId: "rtw" }).run();
    buche("a1", "c-a1", "rtw-fach", 7);
    const e = bereiteDemoVor(t.db, { fahrzeug: "rtw", namen: ["RTW A"] });
    const kind = t.db.select().from(lagerorte).where(eq(lagerorte.parentId, e.teams[0].fahrzeugId)).all();
    expect(kind).toMatchObject([{ name: "Schublade" }]);
    expect(bestandJeArtikelAnOrt(t.db, kind[0].id).get("a1")).toBe(7);
  });

  it("lässt Bestand und Buchungen des Originals unverändert und legt es still", () => {
    const vorher = t.db.select().from(buchungen).where(eq(buchungen.lagerortId, "rtw")).all();
    bereiteDemoVor(t.db, { fahrzeug: "rtw", namen: ["RTW A"] });
    expect(t.db.select().from(buchungen).where(eq(buchungen.lagerortId, "rtw")).all()).toEqual(vorher);
    expect(t.db.select().from(lagerorte).where(eq(lagerorte.id, "rtw")).get())
      .toMatchObject({ aktiv: false, name: "RTW 1", stammId: "stamm-1" });
  });

  it("deaktiviert alle alten Tokens und leert audit_outbox", () => {
    const alteEreignisse = t.db.select().from(auditOutbox).all().map((z) => z.id);
    expect(alteEreignisse.length).toBeGreaterThan(0);
    bereiteDemoVor(t.db, { fahrzeug: "RTW 1", namen: ["RTW A"] });
    expect(t.db.select().from(tokens).where(eq(tokens.id, "t-alt")).get()!.aktiv).toBe(false);
    const danach = new Set(t.db.select().from(auditOutbox).all().map((z) => z.id));
    expect(alteEreignisse.filter((id) => danach.has(id))).toEqual([]);
  });

  it("legt je Team ein Fahrzeug-Token und je Ort einen Ortscode an", () => {
    const jetzt = new Date("2026-12-01T18:00:00Z");
    const e = bereiteDemoVor(t.db, { fahrzeug: "RTW1", namen: ["RTW A", "RTW B"], jetzt });
    expect(e.teams.map((x) => x.name)).toEqual(["RTW A", "RTW B"]);
    expect(e.orte.map((o) => [o.art, o.ortId, o.name])).toEqual([
      ["handlager", HANDLAGER_ID, "Handlager"],
      ["schrank", "s1", "Schrank 1"],
      ["entnahmebox", ENTNAHMEBOX_ID, "Entnahmebox"],
    ]);
    const codes = [...e.teams, ...e.orte].map((x) => x.code);
    expect(new Set(codes).size).toBe(5);
    const aktive = t.db.select().from(tokens).where(eq(tokens.aktiv, true)).all();
    expect(aktive.map((z) => z.code).sort()).toEqual([...codes].sort());
    expect(aktive.every((z) => z.createdBy === "demo" && z.createdAt.getTime() === jetzt.getTime())).toBe(true);
    expect(aktive.find((z) => z.ortId === "s1")!.label).toBe("Dienstabend Schrank 1");

    // Nachgelesen in `_lib/helferZugang.ts` (Funktion `befund`): ein Token ohne `ortId` hat
    // die volle Reichweite, und `zielTyp: "fahrzeug"` bindet es an die Kopie. Der Scan landet
    // im Check dieser Kopie. Das Entnahme-Ziel belegt die Bindung NICHT vor: es kommt allein
    // aus dem Cookie `ZIEL_COOKIE` (`_lib/entnahmeZiel.ts`), das Team wählt es einmal selbst.
    const teamA = aktive.find((z) => z.code === e.teams[0].code)!;
    expect(teamA).toMatchObject({ label: "RTW A", ortId: null, zielTyp: "fahrzeug", zielId: e.teams[0].fahrzeugId });
    expect(reichweiteAus(teamA.ortId)).toEqual(VOLLE_REICHWEITE);
    expect(fahrzeugBindungAus(teamA.zielTyp, teamA.zielId)).toBe(e.teams[0].fahrzeugId);
    expect(ortcodeZielPfad(teamA.ortId, teamA.zielTyp, teamA.zielId))
      .toBe(`/helfer/fahrzeug?fz=${e.teams[0].fahrzeugId}`);
  });

  it("bricht ab bei unbekanntem Fahrzeug, ohne oder mit doppelten Namen, und beim zweiten Lauf", () => {
    const vorher = orteAnzahl();
    expect(() => bereiteDemoVor(t.db, { fahrzeug: "KTW 9", namen: ["RTW A"] })).toThrow(/nicht gefunden/);
    expect(() => bereiteDemoVor(t.db, { fahrzeug: "RTW1", namen: [] })).toThrow(/eigenen Namen/);
    expect(() => bereiteDemoVor(t.db, { fahrzeug: "RTW1", namen: ["RTW A", " RTW A"] })).toThrow(/eigenen Namen/);
    expect(orteAnzahl()).toBe(vorher);
    expect(t.db.select().from(tokens).where(eq(tokens.id, "t-alt")).get()!.aktiv).toBe(true);

    t.db.insert(lagerorte).values({ id: "rtw-zwilling", name: "RTW1", typ: "fahrzeug" }).run();
    expect(() => bereiteDemoVor(t.db, { fahrzeug: "RTW1", namen: ["RTW A"] })).toThrow(/mehrdeutig/);
    expect(orteAnzahl()).toBe(vorher + 1);

    bereiteDemoVor(t.db, { fahrzeug: "rtw", namen: ["RTW A"] });
    expect(orteAnzahl()).toBe(vorher + 2);
    expect(() => bereiteDemoVor(t.db, { fahrzeug: "rtw", namen: ["RTW A"] }))
      .toThrow("Diese Datenbank ist schon für den Dienstabend vorbereitet.");
    expect(orteAnzahl()).toBe(vorher + 2);
  });

  it("schreibt keine Anfangsbuchung für Bestand 0 und übernimmt negativen Bestand", () => {
    const e = bereiteDemoVor(t.db, { fahrzeug: "rtw", namen: ["RTW A"] });
    const anfang = t.db.select().from(buchungen).where(eq(buchungen.referenz, DEMO_ANFANG_REFERENZ)).all();
    expect(anfang.every((b) => b.lagerortId === e.teams[0].fahrzeugId && b.typ === "korrektur" && b.menge !== 0)).toBe(true);
    expect(anfang.map((b) => [b.artikelId, b.chargeId, b.menge]).sort()).toEqual([
      ["a1", "c-a1", 5], ["a2", "c-a2", 1], ["a2", "c-a2-neu", 2], ["a4", "c-a4", -1],
    ]);
  });
  it("eine Kopie mit dem Namen eines echten Fahrzeugs übernimmt dessen Kennzeichen und legt es still", () => {
    t.db.insert(lagerorte).values({ id: "ktw", name: "KTW 7", typ: "fahrzeug", kennung: "K7", einheitenart: "fahrzeug" }).run();
    const e = bereiteDemoVor(t.db, { fahrzeug: "rtw", namen: ["RTW 1", "KTW 7"] });
    const ort = (id: string) => t.db.select().from(lagerorte).where(eq(lagerorte.id, id)).get()!;
    expect(ort(e.teams[0].fahrzeugId)).toMatchObject({ name: "RTW 1", kennung: "RTW1", aktiv: true });
    expect(ort(e.teams[1].fahrzeugId)).toMatchObject({ name: "KTW 7", kennung: "K7", aktiv: true });
    expect(ort("rtw").aktiv).toBe(false);
    expect(ort("ktw").aktiv).toBe(false);
  });
});
