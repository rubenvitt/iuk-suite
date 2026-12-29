import { describe, expect, it } from "vitest";
import { fahrzeugeFaelligkeiten } from "../faelligkeiten";
import { ladeAkte } from "../akte/daten";
import { auswerten } from "../akte/regeln";
import { loescheFahrzeug, setzeAktiv, speichereFahrzeug } from "../daten";
import { fahrzeugEingabe } from "../eingabe";
import { testDb, type TestDb } from "../testDb";
import { ladeCheckKontext, speichereCheck, sperreMitMeldung } from "./check";
import { bearbeiteMeldung, ladeCheck, ladeMeldung, setzeEinsatz, speichereMeldungen } from "./daten";
import { aufgaben, fuhrparkStaende, ladeZusatz, setzeTermin, speichereZusatz } from "./fuhrpark";
import { fuhrparkStand, zusatzEingabe, type ZusatzKategorie } from "./fuhrparkRegeln";
import type { CheckArt, CheckEingabe } from "./typen";

/** IDA-490, Etappe 4 — Frist, eigene Prüfpunkte und Aufgaben des Fuhrparkchecks. */
const HEUTE = "2026-12-29";
const JETZT = new Date("2026-12-29T09:00:00Z");
const QUELLE = { typ: "oidc" as const, id: "sub" };

const fahrzeug = (db: TestDb, kenner = "11-83-1") => speichereFahrzeug(db, null, fahrzeugEingabe.parse({
  art: "fahrzeug", typ: "RTW", funkrufname: `Rotkreuz Uelzen ${kenner}`, funkkenner: kenner, kennzeichen: "", standort: "Uelzen", bemerkung: "", aktiv: true,
}));

const LADEBORDWAND: ZusatzKategorie[] = [
  { schluessel: "x_lbw", titel: "Ladebordwand", aktiv: true, punkte: [
    { schluessel: "x_plattform", titel: "Plattform", aktiv: true }, { schluessel: "x_leuchten", titel: "Warnleuchten", aktiv: false },
  ] },
  { schluessel: "x_kran", titel: "Kran", aktiv: false, punkte: [{ schluessel: "x_haken", titel: "Haken", aktiv: true }] },
];

function sendung(db: TestDb, stammId: string, art: CheckArt, vorgangId = "v1"): CheckEingabe {
  return {
    art, stammId, vorgangId, name: "Alex Beispiel", km: 1000, kmNiedrigerBestaetigt: false, bemerkung: "", frei: [],
    punkte: ladeCheckKontext(db, stammId, art)!.vorlage.flatMap((k) => k.punkte.map((p) => ({ punkt: p.schluessel, ergebnis: "ok" as const, ...(p.stufe ? { stufe: "voll" as const } : {}), maengel: [] }))),
  };
}
const punkte = (db: TestDb, id: string, art: CheckArt) => ladeCheckKontext(db, id, art)!.vorlage.flatMap((k) => k.punkte.map((p) => p.schluessel));

describe("fuhrparkStand", () => {
  it("rechnet sechs Kalendermonate ab dem letzten Abschluss, davor zählt der Termin von Hand", () => {
    expect(fuhrparkStand(null, null, HEUTE)).toMatchObject({ naechster: null, stufe: "offen" });
    expect(fuhrparkStand(null, "2027-03-01", HEUTE)).toMatchObject({ naechster: "2027-03-01", stufe: "ok" });
    expect(fuhrparkStand("2026-08-31", "2026-09-01", HEUTE)).toMatchObject({ naechster: "2027-02-28", stufe: "ok" });
  });
  it("ab 30 Tagen vorher bald, am Tag selbst noch nicht überfällig, danach mit dem ursprünglichen Datum", () => {
    expect(fuhrparkStand(null, "2027-01-29", HEUTE).stufe).toBe("ok");
    expect(fuhrparkStand(null, "2027-01-28", HEUTE).stufe).toBe("bald");
    expect(fuhrparkStand(null, HEUTE, HEUTE)).toMatchObject({ stufe: "bald", text: "heute fällig" });
    expect(fuhrparkStand(null, "2026-12-28", HEUTE)).toMatchObject({ stufe: "ueberfaellig", text: "überfällig seit 28.12.2026" });
  });
});

describe("eigene Prüfpunkte", () => {
  it("stehen nur im Fuhrparkcheck, hinter den technischen, ohne ausgeschaltete", () => {
    const db = testDb();
    const f = fahrzeug(db);
    speichereZusatz(db, f.id, LADEBORDWAND);
    expect(punkte(db, f.id, "fuhrpark")).toEqual([...punkte(db, f.id, "technisch"), "x_plattform"]);
  });

  it("der abgeschlossene Check behält seine Fassung, neue Checks nehmen die neue", () => {
    const db = testDb();
    const f = fahrzeug(db);
    speichereZusatz(db, f.id, LADEBORDWAND);
    const { checkId } = speichereCheck(db, sendung(db, f.id, "fuhrpark"), QUELLE, new Map(), JETZT);
    speichereZusatz(db, f.id, [{ ...LADEBORDWAND[0], titel: "Hebebühne", punkte: [{ schluessel: "x_plattform", titel: "Bühne", aktiv: true }] }]);
    expect(ladeCheck(db, checkId)!.vorlage.at(-1)).toMatchObject({ titel: "Ladebordwand", punkte: [{ titel: "Plattform" }] });
    expect(ladeCheckKontext(db, f.id, "fuhrpark")!.vorlage.at(-1)).toMatchObject({ titel: "Hebebühne", punkte: [{ titel: "Bühne" }] });
  });

  it("ein Mangel daran trägt Herkunft und Titel, auch beim Sperren mitten im Check", () => {
    const db = testDb();
    const f = fahrzeug(db);
    speichereZusatz(db, f.id, LADEBORDWAND);
    const { meldungId } = sperreMitMeldung(db, { art: "fuhrpark", stammId: f.id, vorgangId: "s", name: "Alex Beispiel", punkt: "x_plattform", beschreibung: "Klemmt", schadensstelle: "", fotos: 0 });
    expect(ladeMeldung(db, meldungId)).toMatchObject({ herkunft: "fuhrparkcheck", kategorie: "x_lbw", punkt: "x_plattform", punktTitel: "Plattform" });
  });

  it("die Eingabe verlangt Bezeichnungen, eigene Schlüssel und keine doppelten", () => {
    const mit = (k: unknown) => zusatzEingabe.safeParse({ kategorien: [k] }).success;
    expect(mit(LADEBORDWAND[0])).toBe(true);
    expect(mit({ ...LADEBORDWAND[0], titel: " " })).toBe(false);
    expect(mit({ ...LADEBORDWAND[0], punkte: [] })).toBe(false);
    expect(mit({ ...LADEBORDWAND[0], punkte: [{ schluessel: "bremslicht", titel: "Bremslicht", aktiv: true }] })).toBe(false);
    expect(zusatzEingabe.safeParse({ kategorien: [LADEBORDWAND[0], LADEBORDWAND[0]] }).success).toBe(false);
  });
});

describe("Frist am Fahrzeug", () => {
  it("nur der Abschluss des Fuhrparkchecks setzt sie neu; danach ist der Termin von Hand gesperrt", () => {
    const db = testDb();
    const f = fahrzeug(db);
    setzeTermin(db, f.id, "2026-12-01");
    speichereCheck(db, sendung(db, f.id, "technisch"), QUELLE, new Map(), JETZT);
    expect(fuhrparkStaende(db, HEUTE).get(f.id)).toMatchObject({ letzter: null, stufe: "ueberfaellig" });
    speichereCheck(db, sendung(db, f.id, "fuhrpark", "v2"), QUELLE, new Map(), JETZT);
    expect(fuhrparkStaende(db, HEUTE).get(f.id)).toMatchObject({ letzter: HEUTE, naechster: "2027-06-29", stufe: "ok" });
    expect(() => setzeTermin(db, f.id, "2027-01-01")).toThrow("schon einen Fuhrparkcheck");
  });

  it("überfällig lässt Einsatzbereitschaft und Gesamtstand unberührt und steht in „Was steht an“", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const vorher = auswerten(ladeAkte(db, f.id)!, HEUTE).stufe;
    setzeTermin(db, f.id, "2026-12-01");
    const akte = ladeAkte(db, f.id)!;
    expect(akte.fahrzeug.einsatz.status).toBe("einsatzbereit");
    expect(auswerten(akte, HEUTE).stufe).toBe(vorher);
    expect(fahrzeugeFaelligkeiten(JETZT, db)).toEqual([expect.objectContaining({ art: "Fuhrparkcheck", dringlichkeit: "ueberfaellig", zustand: "fällig seit 01.12.2026", pfad: `/fahrzeug/${f.id}` })]);
    setzeAktiv(db, f.id, false);
    expect(fahrzeugeFaelligkeiten(JETZT, db)).toEqual([]);
    loescheFahrzeug(db, f.id);
    expect(ladeZusatz(db, f.id)).toEqual([]);
    expect(fuhrparkStaende(db, HEUTE).size).toBe(0);
  });
});

describe("Aufgaben", () => {
  it("nennt Ungeklärte, Meldungen ohne Zuständigkeit und fällige Checks, sonst nichts", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const g = fahrzeug(db, "11-83-2");
    expect(aufgaben(db, HEUTE)).toEqual([]);
    setzeEinsatz(db, f.id, { status: "ungeklaert", text: "Bremse?", name: "Alex", bestaetigt: false }, JETZT);
    const [id] = speichereMeldungen(db, { stammId: g.id, vorgangId: "m", herkunft: "direkt", name: "Alex", meldungen: [{ position: 0, kategorie: null, punkt: null, beschreibung: "Delle", schadensstelle: null, einschaetzung: "einsatzbereit", fotos: 0 }] }, JETZT).ids;
    setzeTermin(db, g.id, "2027-01-10");
    setzeTermin(db, f.id, "2027-06-01");
    expect(aufgaben(db, HEUTE).map((l) => [l.schluessel, l.eintraege.map((e) => e.href)])).toEqual([
      ["ungeklaert", [`/fahrzeug/${f.id}`]], ["ohne_zustaendig", [`/meldungen/${id}`]], ["fuhrparkcheck", [`/fahrzeug/${g.id}`]],
    ]);
    bearbeiteMeldung(db, id, { status: "offen", zustaendig: "Werkstatt", notizen: "", massnahme: "", erledigtAm: null }, "Alex", HEUTE, JETZT);
    expect(aufgaben(db, HEUTE).map((l) => l.schluessel)).toEqual(["ungeklaert", "fuhrparkcheck"]);
  });
});
