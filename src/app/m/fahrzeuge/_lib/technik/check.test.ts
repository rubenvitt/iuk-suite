import { describe, expect, it } from "vitest";
import { speichereTechnik, ladeAkte, trageKilometerEin } from "../akte/daten";
import { speichereFahrzeug } from "../daten";
import { fahrzeugEingabe } from "../eingabe";
import { testDb, type TestDb } from "../testDb";
import { bekannteMeldungen, ladeCheckKontext, meldungFuerSitzung, speichereCheck, sperreMitMeldung, vorabKennungen } from "./check";
import { KM_NIEDRIGER, pruefeCheckEingabe } from "./checkRegeln";
import { ladeCheck, ladeMeldung, speichereMeldungen, TechnikFehler } from "./daten";
import { checkEingabe } from "./eingabe";
import { fahrzeugeSofortmeldungen, vermerkeFahrzeugeSofortmeldungen } from "../faelligkeiten";
import type { CheckEingabe, MangelEintrag } from "./typen";

const JETZT = new Date("2026-12-29T09:00:00Z");
const QUELLE = { typ: "uebergang" as const, id: "Karte RTW" };

function fahrzeug(db: TestDb, teil: Record<string, unknown> = {}) {
  return speichereFahrzeug(db, null, fahrzeugEingabe.parse({
    art: "fahrzeug", typ: "RTW", funkrufname: "Rotkreuz Uelzen 11-83-1", funkkenner: "11-83-1", kennzeichen: "UE-RK 831", standort: "Uelzen",
    bemerkung: "", aktiv: true, ...teil,
  }));
}

/** Eine vollständige Sendung: jeder Punkt in Ordnung, Füllstände voll. */
function sendung(db: TestDb, stammId: string, teil: Partial<CheckEingabe> = {}): CheckEingabe {
  const art = teil.art ?? "technisch";
  const k = ladeCheckKontext(db, stammId, art)!;
  return {
    art, stammId, vorgangId: "vorgang-1", name: "Alex Beispiel", km: k.anhaenger ? null : 1000, kmNiedrigerBestaetigt: false, bemerkung: "",
    punkte: k.vorlage.flatMap((x) => x.punkte.map((p) => ({ punkt: p.schluessel, ergebnis: "ok" as const, ...(p.stufe ? { stufe: "voll" as const } : {}), maengel: [] }))),
    frei: [], ...teil,
  };
}
const mitMangel = (e: CheckEingabe, punkt: string, maengel: MangelEintrag[]): CheckEingabe =>
  ({ ...e, punkte: e.punkte.map((p) => (p.punkt === punkt ? { ...p, ergebnis: "mangel", maengel } : p)) });
const neu = (schluessel: string, einschaetzung: "einsatzbereit" | "unklar" | "nicht_einsatzbereit" = "einsatzbereit"): MangelEintrag =>
  ({ art: "neu", schluessel, beschreibung: "Bremslicht links defekt", schadensstelle: "hinten links", einschaetzung, fotos: 0 });
const anzahl = (db: TestDb, tabelle: string) => (db.$client.prepare(`SELECT count(*) AS n FROM ${tabelle}`).get() as { n: number }).n;

describe("pruefeCheckEingabe — dieselben Regeln am Telefon und am Server", () => {
  it("verlangt Kilometerstand, jedes Ergebnis, Begründung, Füllstand und einen Mangel", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const k = ladeCheckKontext(db, f.id)!;
    const e = sendung(db, f.id);
    expect(pruefeCheckEingabe(e, k)).toBeNull();
    expect(pruefeCheckEingabe({ ...e, km: null }, k)?.feld).toBe("km");
    expect(pruefeCheckEingabe({ ...e, punkte: e.punkte.slice(1) }, k)?.feld).toBe(`punkt.${e.punkte[0].punkt}`);
    const ng = { ...e, punkte: e.punkte.map((p) => (p.punkt === "scheiben" ? { ...p, ergebnis: "nicht_geprueft" as const } : p)) };
    expect(pruefeCheckEingabe(ng, k)?.feld).toBe("punkt.scheiben.begruendung");
    const ohneStufe = { ...e, punkte: e.punkte.map((p) => (p.punkt === "tank" ? { ...p, stufe: undefined } : p)) };
    expect(pruefeCheckEingabe(ohneStufe, k)?.feld).toBe("punkt.tank.stufe");
    expect(pruefeCheckEingabe(mitMangel(e, "bremslicht", []), k)?.feld).toBe("punkt.bremslicht");
    expect(pruefeCheckEingabe(mitMangel(e, "bremslicht", [{ ...neu("a"), beschreibung: "" } as MangelEintrag]), k)?.feld).toBe("mangel.a.beschreibung");
    expect(pruefeCheckEingabe({ ...e, punkte: [...e.punkte, { punkt: "rampe", ergebnis: "ok", maengel: [] }] }, k)?.feld).toBe("punkt.rampe");
  });

  it("ein niedrigerer Kilometerstand braucht die Bestätigung; der Anhänger keinen", () => {
    const db = testDb();
    const f = fahrzeug(db);
    trageKilometerEin(db, f.id, { km: 5000 }, "2026-12-01");
    const k = ladeCheckKontext(db, f.id)!;
    expect(pruefeCheckEingabe(sendung(db, f.id, { km: 4000 }), k)).toEqual({ feld: "km", fehler: KM_NIEDRIGER });
    expect(pruefeCheckEingabe(sendung(db, f.id, { km: 4000, kmNiedrigerBestaetigt: true }), k)).toBeNull();
    const a = fahrzeug(db, { art: "anhaenger", funkkenner: "", kennzeichen: "", typ: "Anhänger", funkrufname: "Anhänger 1" });
    const ka = ladeCheckKontext(db, a.id)!;
    expect(pruefeCheckEingabe(sendung(db, a.id, { km: null }), ka)).toBeNull();
  });
});

describe("speichereCheck", () => {
  it("schreibt Check, Meldung, Verknüpfung und Kilometerstand; dieselbe Sendung zweimal schreibt nichts Neues", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const e = mitMangel(sendung(db, f.id, { km: 84_210 }), "bremslicht", [neu("a", "nicht_einsatzbereit")]);
    const vorab = new Map([...vorabKennungen(e)].map(([k, v]) => [k, v.id]));
    const r = speichereCheck(db, e, QUELLE, vorab, JETZT);
    expect(r.schon).toBe(false);
    expect(r.meldungen).toEqual([vorab.get("a")]);
    const c = ladeCheck(db, r.checkId)!;
    expect(c).toMatchObject({ km: 84_210, kmVorher: null, kmHinweis: "uebernommen", name: "Alex Beispiel", maengel: 1 });
    expect(c.ergebnisse.find((x) => x.punkt === "bremslicht")).toEqual({ punkt: "bremslicht", ergebnis: "mangel", meldungen: [vorab.get("a")] });
    expect(c.ergebnisse.find((x) => x.punkt === "tank")).toMatchObject({ stufe: "voll" });
    expect(c.meldungen).toEqual([expect.objectContaining({ id: vorab.get("a"), art: "neu" })]);
    expect(ladeAkte(db, f.id)!.km).toBe(84_210);
    expect(ladeAkte(db, f.id)!.fahrzeug.einsatz.status).toBe("nicht_einsatzbereit");
    expect(ladeMeldung(db, vorab.get("a")!)).toMatchObject({ herkunft: "technikcheck", punktTitel: "Bremslicht", kategorie: "licht" });

    const nochmal = speichereCheck(db, e, QUELLE, new Map(), JETZT);
    expect(nochmal).toEqual({ checkId: r.checkId, schon: true, meldungen: [] });
    expect(anzahl(db, "technikcheck")).toBe(1);
    expect(anzahl(db, "fahrzeugmeldung")).toBe(1);
  });

  it("gleicher Stand bleibt, niedrigerer bestätigt bleibt in der Akte, Anhänger ohne Kilometer", () => {
    const db = testDb();
    const f = fahrzeug(db);
    trageKilometerEin(db, f.id, { km: 5000 }, "2026-12-01");
    const g = speichereCheck(db, sendung(db, f.id, { km: 5000, vorgangId: "v-gleich" }), QUELLE, new Map(), JETZT);
    expect(ladeCheck(db, g.checkId)).toMatchObject({ kmHinweis: "gleich", kmVorher: 5000 });
    expect(() => speichereCheck(db, sendung(db, f.id, { km: 4000, vorgangId: "v-tief" }), QUELLE, new Map(), JETZT)).toThrow(TechnikFehler);
    const t = speichereCheck(db, sendung(db, f.id, { km: 4000, vorgangId: "v-tief", kmNiedrigerBestaetigt: true }), QUELLE, new Map(), JETZT);
    expect(ladeCheck(db, t.checkId)).toMatchObject({ kmHinweis: "niedriger", km: 4000 });
    expect(ladeAkte(db, f.id)!.km).toBe(5000);
    const a = fahrzeug(db, { art: "anhaenger", funkkenner: "", kennzeichen: "", typ: "Anhänger", funkrufname: "Anhänger 1" });
    const ca = speichereCheck(db, sendung(db, a.id, { vorgangId: "v-anh" }), QUELLE, new Map(), JETZT);
    expect(ladeCheck(db, ca.checkId)).toMatchObject({ km: null, kmHinweis: "anhaenger" });
  });

  it("„Bereits gemeldet“ wird eine Ergänzung mit Verknüpfung erneut, der Status der Meldung bleibt", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const alt = speichereMeldungen(db, { stammId: f.id, vorgangId: "alt", herkunft: "direkt", name: "Kim Muster", meldungen: [{
      position: 0, kategorie: "licht", punkt: "bremslicht", beschreibung: "Bremslicht flackert", schadensstelle: null, einschaetzung: "einsatzbereit", fotos: 0,
    }] }, JETZT).ids[0];
    const e = mitMangel(sendung(db, f.id), "bremslicht", [{ art: "bekannt", schluessel: "b", meldungId: alt, beobachtung: "", fotos: 0 }]);
    const r = speichereCheck(db, e, QUELLE, new Map(), JETZT);
    const m = ladeMeldung(db, alt)!;
    expect(m.status).toBe("offen");
    expect(m.ergaenzungen).toEqual([expect.objectContaining({ checkId: r.checkId, beobachtung: "Im Technischen Check erneut festgestellt." })]);
    expect(m.verknuepfungen).toEqual([expect.objectContaining({ checkId: r.checkId, art: "erneut" })]);
    expect(ladeCheck(db, r.checkId)!.meldungen).toEqual([expect.objectContaining({ id: alt, art: "erneut" })]);
  });

  it("eine Meldung eines anderen Fahrzeugs lehnt die Sendung ab, ohne etwas zu schreiben", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const andere = fahrzeug(db, { funkkenner: "11-83-2", kennzeichen: "UE-RK 832", funkrufname: "Rotkreuz Uelzen 11-83-2" });
    const fremd = speichereMeldungen(db, { stammId: andere.id, vorgangId: "x", herkunft: "direkt", name: "Kim Muster", meldungen: [{
      position: 0, kategorie: null, punkt: null, beschreibung: "Delle", schadensstelle: null, einschaetzung: "einsatzbereit", fotos: 0,
    }] }, JETZT).ids[0];
    const e = mitMangel(sendung(db, f.id), "bremslicht", [{ art: "bekannt", schluessel: "b", meldungId: fremd, beobachtung: "", fotos: 0 }]);
    expect(() => speichereCheck(db, e, QUELLE, new Map(), JETZT)).toThrow("gehört nicht zu diesem Fahrzeug");
    expect(anzahl(db, "technikcheck")).toBe(0);
    expect(anzahl(db, "meldungsergaenzung")).toBe(0);
  });

  it("sperren mitten im Check: sofort gesperrt, idempotent, beim Abschluss nur verknüpft", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const s = sperreMitMeldung(db, { art: "technisch", stammId: f.id, vorgangId: "sperre-1", name: "Alex Beispiel", punkt: "bremslicht", beschreibung: "Bremse ohne Druck", schadensstelle: "", fotos: 0 }, undefined, JETZT);
    expect(ladeAkte(db, f.id)!.fahrzeug.einsatz).toMatchObject({ status: "nicht_einsatzbereit", text: "Bremse ohne Druck" });
    expect(sperreMitMeldung(db, { art: "technisch", stammId: f.id, vorgangId: "sperre-1", name: "Alex Beispiel", punkt: "bremslicht", beschreibung: "Bremse ohne Druck", schadensstelle: "", fotos: 0 })).toEqual({ meldungId: s.meldungId, schon: true });
    expect(bekannteMeldungen(db, f.id).map((b) => b.id)).toEqual([s.meldungId]);
    const r = speichereCheck(db, mitMangel(sendung(db, f.id), "bremslicht", [{ art: "gesperrt", schluessel: "g", meldungId: s.meldungId }]), QUELLE, new Map(), JETZT);
    expect(r.meldungen).toEqual([]);
    expect(ladeMeldung(db, s.meldungId)!.verknuepfungen).toEqual([expect.objectContaining({ checkId: r.checkId, art: "neu" })]);
    expect(anzahl(db, "fahrzeugmeldung")).toBe(1);
  });

  it("ohne Namen: Check und Sperre gehen durch; steht der Name am Ende doch da, bekommt ihn auch die Sperre (IDA-533)", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const sperre = (vorgangId: string) => sperreMitMeldung(db, { art: "technisch", stammId: f.id, vorgangId, name: "", punkt: "bremslicht", beschreibung: "Bremse ohne Druck", schadensstelle: "", fotos: 0 }, undefined, JETZT).meldungId;
    const schliesseAb = (vorgangId: string, name: string, meldungId: string) =>
      speichereCheck(db, { ...mitMangel(sendung(db, f.id), "bremslicht", [{ art: "gesperrt", schluessel: "g", meldungId }]), vorgangId, name }, QUELLE, new Map(), JETZT).checkId;
    const [ohne, mit] = [sperre("s1"), sperre("s2")];
    expect(ladeCheck(db, schliesseAb("c1", " ", ohne))!.name).toBe("");
    expect(ladeMeldung(db, ohne)!.name).toBe("");
    schliesseAb("c2", "Alex Beispiel", mit);
    const m = ladeMeldung(db, mit)!;
    expect([m.name, ...m.verlauf.map((v) => v.name)]).toEqual(Array(1 + m.verlauf.length).fill("Alex Beispiel"));
    expect(ladeMeldung(db, ohne)!.name).toBe("");
  });

  it("die Sitzung sieht Fotos nur offener Meldungen ihres Fahrzeugs", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const andere = fahrzeug(db, { funkkenner: "11-83-2", kennzeichen: "UE-RK 832", funkrufname: "Rotkreuz Uelzen 11-83-2" });
    const s = sperreMitMeldung(db, { art: "technisch", stammId: f.id, vorgangId: "s", name: "Alex Beispiel", punkt: null, beschreibung: "Delle", schadensstelle: "", fotos: 2 });
    expect(meldungFuerSitzung(db, s.meldungId, f.id)).toEqual({ fotos: 2 });
    expect(meldungFuerSitzung(db, s.meldungId, andere.id)).toBeNull();
  });

  it("die Besonderheiten der Akte blenden Punkte ein", () => {
    const db = testDb();
    const f = fahrzeug(db);
    speichereTechnik(db, f.id, { ...ladeAkte(db, f.id)!.technik, besonderheiten: ["Rampe"] });
    expect(ladeCheckKontext(db, f.id)!.vorlage.flatMap((k) => k.punkte.map((p) => p.schluessel))).toContain("rampe");
  });
});

describe("checkEingabe — das Schema der Route", () => {
  it("nimmt eine Sendung an und lehnt eine fremde Mangelart ab", () => {
    const db = testDb();
    const f = fahrzeug(db);
    expect(checkEingabe.safeParse(sendung(db, f.id)).success).toBe(true);
    const e = mitMangel(sendung(db, f.id), "bremslicht", [{ art: "gibtsnicht" } as unknown as MangelEintrag]);
    expect(checkEingabe.safeParse(e).success).toBe(false);
  });
});

describe("Sofort-Push (Entscheidung 5)", () => {
  it("nur nicht einsatzbereit und unklar, ohne Namen und Freitext, nach dem Vermerk nicht mehr", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const e = mitMangel(sendung(db, f.id), "bremslicht", [neu("a", "nicht_einsatzbereit"), neu("b", "einsatzbereit"), neu("c", "unklar")]);
    speichereCheck(db, e, QUELLE, new Map(), JETZT);
    const m = fahrzeugeSofortmeldungen(new Date(JETZT.getTime() - 60_000), db);
    expect(m).toHaveLength(2);
    expect(m[0]).toMatchObject({ art: "Fahrzeugmeldung", titel: "Mangel gemeldet: RTW 11-83-1" });
    const text = JSON.stringify(m);
    expect(text).not.toContain("Alex");
    expect(text).not.toContain("Bremslicht links defekt");
    vermerkeFahrzeugeSofortmeldungen(m.map((x) => x.id), JETZT, db);
    expect(fahrzeugeSofortmeldungen(new Date(JETZT.getTime() - 60_000), db)).toEqual([]);
  });
});
