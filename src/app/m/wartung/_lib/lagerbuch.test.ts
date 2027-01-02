import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { BereitgestelltesFahrzeug } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { bereitgestellteGeraete, type BereitgestelltesGeraet } from "@/app/m/lagerbuch/_lib/bereitstellung";
import { lagerbuchFaelligkeiten } from "@/app/m/lagerbuch/_lib/faelligkeiten";
import { migrierteTestDb, type TestDb as LagerbuchDb } from "@/app/m/lagerbuch/_db/testdb";
import { bzGeraete, geraete as lbGeraete, lagerorte, o2Flaschen, o2Messungen } from "@/app/m/lagerbuch/_db/schema";
import { artPruefart, geraet, geraetPruefart, startfrist } from "../_db/schema";
import { ladeGeraet } from "./daten";
import { fristStand } from "./fristen";
import { abgleichen, mtkFuerLagerbuch, planeAbgleich, uebernehmbare, uebernehmen, type Uebernahmeziel } from "./lagerbuch";
import { Abgelehnt, erledigtEintragen, geraetAendern, geraetAktiv, geraetLoeschen } from "./schreiben";
import { START } from "./startbestand";
import { testDb } from "./testDb";

const HEUTE = "2026-12-14";
const RTW: BereitgestelltesFahrzeug = {
  id: "fz-rtw", art: "fahrzeug" as BereitgestelltesFahrzeug["art"], typ: "RTW", funkrufname: "Rotkreuz Musterstadt 83-1", funkkenner: "83-1",
  kennzeichen: null, standort: "", aktiv: true,
};

function lb(teil: Partial<BereitgestelltesGeraet> & { id: string }): BereitgestelltesGeraet {
  return {
    typ: "medizin", name: "corpuls C3", einheit: { name: "RTW 1", typ: "fahrzeug", fahrzeugId: RTW.id }, fachLabel: "Heck – Geräte",
    hiorgId: null, aktiv: true, mtkFaellig: "2027-03-01", ...teil,
  };
}

const SANITAET = { gruppeId: START.gruppe.sanitaet, artId: START.art.medizin };
const bestaetige = (db: ReturnType<typeof testDb>, g: BereitgestelltesGeraet, ziel: Uebernahmeziel = SANITAET) => uebernehmen(db, [g.id], ziel, [g], [RTW], 1)[0];

const akte = (db: ReturnType<typeof testDb>, lagerbuchId: string) => db.select().from(geraet).where(eq(geraet.lagerbuchId, lagerbuchId)).get()!;

describe("Geräte aus dem Lagerbuch (IDA-477)", () => {
  it("IDA-559: der Abgleich legt nichts an; bestätigt kommt das Medizingerät mit Fahrzeug, Fach und der MTK als erster Frist", () => {
    const db = testDb();
    const quelle = [lb({ id: "c3" }), lb({ id: "spine", typ: "objekt", name: "Spineboard", mtkFaellig: null })];
    expect(abgleichen(db, quelle, [RTW], 1)).toEqual({ geaendert: 0, ausgemustert: 0 });
    expect(db.select().from(geraet).all()).toEqual([]);
    expect(uebernehmbare(db, quelle, [RTW]).map((g) => [g.id, g.herkunft, g.mtkFaellig])).toEqual([["c3", "medizin", "2027-03-01"], ["spine", "objekt", null]]);
    bestaetige(db, quelle[0]);
    const a = akte(db, "c3");
    expect(a).toMatchObject({ gruppeId: START.gruppe.sanitaet, artId: START.art.medizin, name: "corpuls C3", ortArt: "fahrzeug", ort: "RTW 83-1", fahrzeugId: RTW.id, fach: "Heck – Geräte" });
    const g = ladeGeraet(db, a.id, HEUTE)!;
    expect(g.ausLagerbuch).toBe(true);
    const mtk = g.staende.find((f) => f.vorlage.id === START.pruefart.mtk)!;
    expect(mtk).toMatchObject({ faelligAm: "2027-03-01", stufe: "ok", letzte: null });
    expect(db.select().from(geraet).where(eq(geraet.lagerbuchId, "spine")).get()).toBeUndefined();
  });

  it("ein zweiter Abgleich ändert nichts; Umbenennen, Umsetzen und Ausmustern ziehen nach, Zurückholen nie", () => {
    const db = testDb();
    bestaetige(db, lb({ id: "c3" }));
    expect(abgleichen(db, [lb({ id: "c3" })], [RTW], 2)).toEqual({ geaendert: 0, ausgemustert: 0 });
    abgleichen(db, [lb({ id: "c3", name: "corpuls C3 neu", einheit: { name: "Lager", typ: "lager", fahrzeugId: null }, fachLabel: null })], [RTW], 3);
    expect(akte(db, "c3")).toMatchObject({ name: "corpuls C3 neu", ortArt: "lager", ort: "Lager", fahrzeugId: null, fach: "" });
    expect(abgleichen(db, [lb({ id: "c3", aktiv: false })], [RTW], 4).ausgemustert).toBe(1);
    expect(akte(db, "c3").aktiv).toBe(false);
    // Wieder aktiv im Lagerbuch: die Akte bleibt, wie die Wartung sie hat.
    abgleichen(db, [lb({ id: "c3" })], [RTW], 5);
    expect(akte(db, "c3").aktiv).toBe(false);
  });

  it("IDA-541: die HiOrg-ID kommt aus dem Lagerbuch, zieht nach und bleibt beim Ändern in der Wartung", () => {
    const db = testDb();
    bestaetige(db, lb({ id: "c3" }));
    expect(akte(db, "c3").hiorgId).toBe("");
    abgleichen(db, [lb({ id: "c3", hiorgId: "123K12345" })], [RTW], 2);
    const a = akte(db, "c3");
    expect(a.hiorgId).toBe("123K12345");
    geraetAendern(db, a.id, { ...a, hiorgId: "999K1", kurz: undefined }, { jetzt: 3, heute: HEUTE });
    expect(akte(db, "c3").hiorgId).toBe("123K12345");
  });

  it("im Lagerbuch gelöscht: die Akte bleibt ausgemustert stehen und lässt sich nicht löschen", () => {
    const db = testDb();
    bestaetige(db, lb({ id: "c3" }));
    expect(planeAbgleich([{ ...akte(db, "c3"), lagerbuchId: "c3" }], [], [RTW]).ausmustern).toHaveLength(1);
    abgleichen(db, [], [RTW], 2);
    const a = akte(db, "c3");
    expect(a.aktiv).toBe(false);
    expect(() => geraetLoeschen(db, a.id)).toThrow(Abgelehnt);
  });

  it("Name, Ort und Fach bleiben beim Ändern in der Wartung, Art und Hinweise nicht", () => {
    const db = testDb();
    bestaetige(db, lb({ id: "c3" }));
    const a = akte(db, "c3");
    geraetAendern(db, a.id, {
      gruppeId: a.gruppeId, artId: a.artId, name: "anders", hersteller: "corpuls", typ: "C3", seriennr: "", hiorgId: "", ortArt: "lager", ort: "Halle",
      fahrzeugId: null, fach: "", stunden: null, hinweise: "Akku laden", pruefanleitung: "",
    }, { jetzt: 2, heute: HEUTE });
    expect(akte(db, "c3")).toMatchObject({ name: "corpuls C3", ort: "RTW 83-1", fach: "Heck – Geräte", hersteller: "corpuls", hinweise: "Akku laden" });
  });

  it("die MTK geht zurück ins Lagerbuch: erst die erste Frist, nach dem Eintragen die neue", () => {
    const db = testDb();
    bestaetige(db, lb({ id: "c3" }));
    expect(mtkFuerLagerbuch(db, HEUTE)).toEqual([{ lagerbuchId: "c3", faellig: "2027-03-01" }]);
    const a = akte(db, "c3");
    erledigtEintragen(db, a.id, { pruefartId: START.pruefart.mtk, am: "2026-12-10", stunden: null, wer: "Fachfirma", notiz: "" }, { jetzt: 5, heute: HEUTE, wer: "Gerätewart" });
    expect(mtkFuerLagerbuch(db, HEUTE)).toEqual([{ lagerbuchId: "c3", faellig: "2028-12-10" }]);
    geraetAktiv(db, a.id, false, { jetzt: 6, heute: HEUTE });
    expect(mtkFuerLagerbuch(db, HEUTE)).toEqual([]);
  });

  it("ohne MTK-Datum im Lagerbuch ist die MTK noch nie erledigt", () => {
    const db = testDb();
    bestaetige(db, lb({ id: "aed", name: "AED", mtkFaellig: null }));
    expect(db.select().from(startfrist).all()).toEqual([]);
    expect(mtkFuerLagerbuch(db, HEUTE)).toEqual([]);
  });

  it("IDA-559: auch mit einem Plan ohne MTK bleibt die Frist, denn das Lagerbuch sperrt sein Feld", () => {
    const db = testDb();
    bestaetige(db, lb({ id: "c3" }), { gruppeId: START.gruppe.technik, artId: START.art.heizung });
    expect(mtkFuerLagerbuch(db, HEUTE)).toEqual([{ lagerbuchId: "c3", faellig: "2027-03-01" }]);
  });

  describe("Wechsel auf einen Plan ohne MTK (IDA-559)", () => {
    const wechsle = (db: ReturnType<typeof testDb>, artId: string) => {
      const a = akte(db, "c3");
      geraetAendern(db, a.id, { ...a, kurz: undefined, artId }, { jetzt: 9, heute: HEUTE });
    };
    const frist = (db: ReturnType<typeof testDb>) => mtkFuerLagerbuch(db, HEUTE).map((m) => m.faellig);

    it("die erste Frist bleibt, auch über Hin und Zurück", () => {
      const db = testDb();
      bestaetige(db, lb({ id: "c3" }));
      wechsle(db, START.art.heizung);
      expect(frist(db)).toEqual(["2027-03-01"]);
      wechsle(db, START.art.medizin);
      wechsle(db, START.art.akku);
      expect(frist(db)).toEqual(["2027-03-01"]);
    });

    it("nach einer Erledigung bleibt der Abstand des alten Plans", () => {
      const db = testDb();
      db.update(artPruefart).set({ monate: 12 }).where(eq(artPruefart.artId, START.art.medizin)).run();
      bestaetige(db, lb({ id: "c3" }));
      erledigtEintragen(db, akte(db, "c3").id, { pruefartId: START.pruefart.mtk, am: "2026-12-10", stunden: null, wer: "Fachfirma", notiz: "" }, { jetzt: 5, heute: HEUTE, wer: "Gerätewart" });
      wechsle(db, START.art.heizung);
      expect(frist(db)).toEqual(["2027-12-10"]);
    });

    it("eine bewusst abgewählte MTK kommt nicht zurück", () => {
      const db = testDb();
      bestaetige(db, lb({ id: "c3" }));
      db.insert(geraetPruefart).values({ geraetId: akte(db, "c3").id, pruefartId: START.pruefart.mtk, an: false }).run();
      wechsle(db, START.art.heizung);
      expect(frist(db)).toEqual([]);
    });
  });

  it("IDA-559: wer verliert, legt keine zweite Akte an", () => {
    const db = testDb();
    const g = lb({ id: "c3" });
    bestaetige(db, g);
    expect(() => bestaetige(db, g)).toThrow(Abgelehnt);
    // Zwei Prozesse, die beide „keine Akte“ gelesen haben: der Index hält.
    expect(() => db.insert(geraet).values({ ...akte(db, "c3"), id: "zweite", kurz: null }).run()).toThrow(/UNIQUE/);
    expect(db.select().from(geraet).all()).toHaveLength(1);
  });

  it("andere Geräte bestätigen, jedes nur einmal", () => {
    const db = testDb();
    const quelle = [
      lb({ id: "c3" }),
      lb({ id: "kochplatte", typ: "objekt", name: "Kochplatte", mtkFaellig: null, einheit: { name: "Betreuungslager", typ: "lager", fahrzeugId: null }, fachLabel: null }),
      lb({ id: "alt", typ: "objekt", name: "Alt", aktiv: false, mtkFaellig: null }),
    ];
    expect(uebernehmbare(db, quelle, [RTW]).map((g) => g.id)).toEqual(["kochplatte", "c3"]);
    const [id] = uebernehmen(db, ["kochplatte"], { gruppeId: START.gruppe.technik, artId: START.art.heizung }, quelle, [RTW], 1);
    expect(ladeGeraet(db, id, HEUTE)).toMatchObject({ name: "Kochplatte", ortArt: "lager", ort: "Betreuungslager", ausLagerbuch: true, gruppeId: START.gruppe.technik });
    expect(uebernehmbare(db, quelle, [RTW]).map((g) => g.id)).toEqual(["c3"]);
    expect(() => uebernehmen(db, ["kochplatte"], { gruppeId: START.gruppe.technik, artId: START.art.heizung }, quelle, [RTW], 2)).toThrow(Abgelehnt);
  });
});

describe("Bis zur Bestätigung verschwindet keine Frist (IDA-559)", () => {
  const JETZT = new Date("2026-12-14T10:00:00Z");
  let t: LagerbuchDb;
  afterEach(() => t.schliessen());

  it("das Lagerbuch warnt aus MTK und Ablaufdatum, solange die Akte fehlt; danach steht dieselbe Frist auch in der Wartung", () => {
    t = migrierteTestDb("wartung-bestaetigung-");
    t.db.insert(lagerorte).values({ id: "rtw", name: "RTW 1", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug" }).run();
    const basis = { lagerortId: "rtw", fachLabel: "G1", createdAt: JETZT };
    t.db.insert(lbGeraete).values([
      { ...basis, id: "defi", typ: "medizin", name: "Defi", mtkFaellig: "2026-12-01" },
      { ...basis, id: "loescher", typ: "objekt", name: "Feuerlöscher", ablaufdatum: "2026-12-02" },
    ]).run();
    const warnt = () => lagerbuchFaelligkeiten(JETZT, t.db).map((f) => [f.titel, f.dringlichkeit]);
    const beide = [["Defi", "ueberfaellig"], ["Feuerlöscher", "ueberfaellig"]];

    const db = testDb();
    abgleichen(db, bereitgestellteGeraete(t.db), [], 1);
    expect(db.select().from(geraet).all()).toEqual([]);
    expect(mtkFuerLagerbuch(db, HEUTE)).toEqual([]);
    expect(warnt()).toEqual(beide);

    uebernehmen(db, ["defi", "loescher"], SANITAET, bereitgestellteGeraete(t.db), [], 2);
    expect(ladeGeraet(db, akte(db, "defi").id, HEUTE)!.staende.find((f) => f.vorlage.id === START.pruefart.mtk)).toMatchObject({ faelligAm: "2026-12-01", stufe: "ueberfaellig" });
    expect(warnt()).toEqual(beide);
  });

  it("BZ-Geräte und Flaschen laufen im Abgleich mit, ihre Warnungen bleiben im Lagerbuch", () => {
    t = migrierteTestDb("wartung-bestaetigung-bz-");
    t.db.insert(lagerorte).values({ id: "rtw", name: "RTW 1", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug" }).run();
    const basis = { lagerortId: "rtw", fachLabel: "G1", createdAt: JETZT };
    t.db.insert(bzGeraete).values({ ...basis, id: "x", name: "Accu-Chek" }).run();
    t.db.insert(o2Flaschen).values({ ...basis, id: "x", name: "O2 2 l", verfall: "2026-11" }).run();
    t.db.insert(o2Messungen).values({ id: "m", flascheId: "x", ts: JETZT, druckBar: 10, quelleTyp: "oidc", quelleId: "sub" }).run();
    const warnt = () => lagerbuchFaelligkeiten(JETZT, t.db).map((f) => f.titel);
    const vorher = warnt();
    expect(vorher).toEqual(expect.arrayContaining([expect.stringContaining("Accu-Chek"), expect.stringContaining("O2 2 l")]));

    const db = testDb();
    expect(uebernehmbare(db, bereitgestellteGeraete(t.db), []).map((g) => g.herkunft).sort()).toEqual(["bz", "sauerstoff"]);
    uebernehmen(db, ["bz:x"], { ...SANITAET, artId: START.art.bz }, bereitgestellteGeraete(t.db), [], 1);
    uebernehmen(db, ["o2:x"], { ...SANITAET, artId: START.art.sauerstoff }, bereitgestellteGeraete(t.db), [], 1);
    expect(db.select().from(startfrist).all()).toEqual([]);
    expect(ladeGeraet(db, akte(db, "o2:x").id, HEUTE)!.staende).toEqual([]);
    expect(warnt()).toEqual(vorher);

    t.db.update(bzGeraete).set({ name: "Accu-Chek Guide", fachLabel: "G2" }).run();
    t.db.update(o2Flaschen).set({ aktiv: false }).run();
    abgleichen(db, bereitgestellteGeraete(t.db), [], 2);
    expect(akte(db, "bz:x")).toMatchObject({ name: "Accu-Chek Guide", fach: "G2", aktiv: true });
    expect(akte(db, "o2:x")).toMatchObject({ name: "O2 2 l", aktiv: false });
  });
});

describe("Erste Frist (IDA-477)", () => {
  const MTK = { id: "m", name: "MTK", wer: "fachfirma" as const, monate: 24, stunden: null, anlass: null };
  it("gilt nur ohne Erledigung und rechnet wie eine Frist", () => {
    expect(fristStand(MTK, null, null, HEUTE, "2027-03-01")).toMatchObject({ stufe: "ok", text: "fällig 01.03.2027" });
    expect(fristStand(MTK, null, null, HEUTE, "2026-12-20")).toMatchObject({ stufe: "bald", text: "fällig in 6 Tagen" });
    expect(fristStand(MTK, null, null, HEUTE, "2026-12-01")).toMatchObject({ stufe: "ueberfaellig", text: "seit 13 Tagen überfällig" });
    expect(fristStand(MTK, { am: "2026-12-10", stunden: null, zeit: 1 }, null, HEUTE, "2026-12-01").faelligAm).toBe("2028-12-10");
  });
});
