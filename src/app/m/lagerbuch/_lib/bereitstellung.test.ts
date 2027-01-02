import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { bzGeraete, geraete, lagerorte, o2Flaschen, tokens } from "../_db/schema";
import { reichweiteAus } from "./helferBereich";
import { ENTNAHMEBOX_ID } from "./konstanten";
import { bereitgestellteGeraete, hiorgIdAusWartung, kartenKopf, mtkAusWartung } from "./bereitstellung";
import { kartenEtikett } from "./zugangHerkunft";

let t: TestDb;
const ANGELEGT = new Date("2026-12-01T10:00:00Z");

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-bereitstellung-");
  const vorhanden = new Set(t.db.select({ id: lagerorte.id }).from(lagerorte).all().map((o) => o.id));
  t.db.insert(lagerorte).values([
    { id: "lager", name: "Hauptlager", typ: "lager", aktiv: true },
    { id: "schrank", name: "Schrank 2", typ: "lager", aktiv: true, parentId: "lager" },
    { id: "rtw", name: "RTW 1", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug", stammId: "fz-1" },
    { id: "tasche", name: "Notfallrucksack", typ: "fahrzeug", aktiv: true, einheitenart: "tasche" },
    { id: "alt", name: "KTW alt", typ: "fahrzeug", aktiv: false, einheitenart: "fahrzeug", stammId: "fz-2" },
    ...(vorhanden.has(ENTNAHMEBOX_ID) ? [] : [{ id: ENTNAHMEBOX_ID, name: "Entnahmebox", typ: "lager" as const, aktiv: true }]),
  ]).run();
  t.db.insert(geraete).values([
    { id: "c3", typ: "medizin", name: "C3", lagerortId: "rtw", fachLabel: "3", hiorgId: "123K12345", mtkFaellig: "2027-05-31", createdAt: ANGELEGT },
    { id: "aed", typ: "medizin", name: "AED", lagerortId: "tasche", fachLabel: "vorn", createdAt: ANGELEGT },
    { id: "platte", typ: "objekt", name: "Kochplatte", lagerortId: "schrank", fachLabel: "oben", mtkFaellig: "2027-01-01", createdAt: ANGELEGT },
    { id: "alt-geraet", typ: "medizin", name: "Absauger", lagerortId: "alt", createdAt: ANGELEGT },
    { id: "aus", typ: "medizin", name: "Pulsoxy", lagerortId: "rtw", aktiv: false, createdAt: ANGELEGT },
    { id: "box", typ: "medizin", name: "Defi Leihe", lagerortId: ENTNAHMEBOX_ID, createdAt: ANGELEGT },
  ]).run();
});

afterEach(() => t.schliessen());

const nach = (id: string) => bereitgestellteGeraete(t.db).find((g) => g.id === id);

describe("bereitgestellteGeraete", () => {
  it("gibt genau diese Felder heraus", () => {
    expect(nach("c3")).toEqual({
      id: "c3", typ: "medizin", name: "C3",
      einheit: { name: "RTW 1", typ: "fahrzeug", fahrzeugId: "fz-1" },
      fachLabel: "3", hiorgId: "123K12345", aktiv: true, mtkFaellig: "2027-05-31",
    });
  });

  it("eine Tasche fährt mit, hat aber kein Stammfahrzeug", () => {
    expect(nach("aed")?.einheit).toEqual({ name: "Notfallrucksack", typ: "fahrzeug", fahrzeugId: null });
  });

  it("ein Schrank zählt zu seinem Lager; im Lager gibt es kein Fach und bei Objekten keine MTK", () => {
    expect(nach("platte")).toMatchObject({
      einheit: { name: "Hauptlager", typ: "lager", fahrzeugId: null }, fachLabel: null, mtkFaellig: null,
    });
  });

  it("ausgemustert: Gerät aus, Einheit aus oder in der Entnahmebox", () => {
    expect(nach("alt-geraet")?.aktiv).toBe(false);
    expect(nach("aus")?.aktiv).toBe(false);
    expect(nach("box")?.aktiv).toBe(false);
  });
});

describe("BZ-Geräte und Sauerstoffflaschen (IDA-559)", () => {
  // Dieselbe ID in allen drei Tabellen: nach außen bleiben es drei Dinge, und zurück trifft es nur das gemeinte.
  beforeEach(() => {
    t.db.insert(bzGeraete).values({ id: "c3", name: "Accu-Chek", lagerortId: "rtw", fachLabel: "5", createdAt: ANGELEGT }).run();
    t.db.insert(o2Flaschen).values({ id: "c3", name: "O2 2 l", lagerortId: "schrank", fachLabel: "x", verfall: "2027-03", createdAt: ANGELEGT }).run();
  });

  it("kommen mit Herkunft und eigenem Vorsatz heraus", () => {
    const einheit = { name: "RTW 1", typ: "fahrzeug", fahrzeugId: "fz-1" };
    expect(nach("c3")).toMatchObject({ typ: "medizin", name: "C3" });
    expect(nach("bz:c3")).toEqual({ id: "bz:c3", typ: "bz", name: "Accu-Chek", einheit, fachLabel: "5", hiorgId: null, aktiv: true, mtkFaellig: null });
    expect(nach("o2:c3")).toEqual({
      id: "o2:c3", typ: "sauerstoff", name: "O2 2 l", einheit: { name: "Hauptlager", typ: "lager", fahrzeugId: null },
      fachLabel: null, hiorgId: null, aktiv: true, mtkFaellig: null,
    });
  });

  it("die MTK geht nur an Geräte, die HiOrg-ID auch ans BZ-Gerät, an eine Flasche keine", () => {
    expect([mtkAusWartung("bz:c3", "2028-12-10", t.db), mtkAusWartung("o2:c3", "2028-12-10", t.db)]).toEqual([false, false]);
    hiorgIdAusWartung("bz:c3", "123K9", t.db);
    expect(() => hiorgIdAusWartung("o2:c3", "123K9", t.db)).toThrow();
    expect([nach("bz:c3")?.hiorgId, nach("c3")?.hiorgId, nach("c3")?.mtkFaellig]).toEqual(["123K9", "123K12345", "2027-05-31"]);
  });
});

describe("mtkAusWartung", () => {
  it("schreibt nur bei Änderung und nur bei Medizingeräten", () => {
    expect(mtkAusWartung("c3", "2028-12-10", t.db)).toBe(true);
    expect(mtkAusWartung("c3", "2028-12-10", t.db)).toBe(false);
    expect(mtkAusWartung("aed", "2028-12-10", t.db)).toBe(true);
    expect(mtkAusWartung("platte", "2028-12-10", t.db)).toBe(false);
    expect(t.db.select().from(geraete).where(eq(geraete.id, "platte")).get()?.mtkFaellig).toBe("2027-01-01");
  });

  it("weist ein falsches Datum ab", () => {
    expect(() => mtkAusWartung("c3", "2028-02-30", t.db)).toThrow();
  });
});

describe("hiorgIdAusWartung (IDA-559)", () => {
  it("trägt eine fehlende Nummer nach, eine vorhandene bleibt", () => {
    hiorgIdAusWartung("aed", "123K9", t.db);
    hiorgIdAusWartung("c3", "123K9", t.db);
    expect([nach("aed")?.hiorgId, nach("c3")?.hiorgId]).toEqual(["123K9", "123K12345"]);
  });
});

describe("kartenKopf (IDA-534)", () => {
  it("nennt Beschriftung und Reichweite der Karte; eine unbekannte Karte hat keinen Kopf", () => {
    t.db.insert(tokens).values({ id: "tk1", code: "482-137", label: "RTW 1", ortId: "rtw", aktiv: true, createdAt: ANGELEGT, createdBy: "test" }).run();
    expect(kartenKopf("tk1", t.db)).toEqual({ etikett: kartenEtikett("RTW 1"), reichweite: reichweiteAus("rtw", false) });
    expect(kartenKopf("gibtsnicht", t.db)).toBeNull();
  });
});
