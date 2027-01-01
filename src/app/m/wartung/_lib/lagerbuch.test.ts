import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { BereitgestelltesFahrzeug } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import type { BereitgestelltesGeraet } from "@/app/m/lagerbuch/_lib/bereitstellung";
import { geraet, startfrist } from "../_db/schema";
import { ladeGeraet } from "./daten";
import { fristStand } from "./fristen";
import { abgleichen, mtkFuerLagerbuch, planeAbgleich, uebernehmbare, uebernehmen } from "./lagerbuch";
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

const akte = (db: ReturnType<typeof testDb>, lagerbuchId: string) => db.select().from(geraet).where(eq(geraet.lagerbuchId, lagerbuchId)).get()!;

describe("Geräte aus dem Lagerbuch (IDA-477)", () => {
  it("legt Medizingeräte von selbst an, mit Fahrzeug, Fach und der MTK als erster Frist", () => {
    const db = testDb();
    const r = abgleichen(db, [lb({ id: "c3" }), lb({ id: "spine", typ: "objekt", name: "Spineboard", mtkFaellig: null })], [RTW], 1);
    expect(r).toEqual({ angelegt: 1, geaendert: 0, ausgemustert: 0 });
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
    abgleichen(db, [lb({ id: "c3" })], [RTW], 1);
    expect(abgleichen(db, [lb({ id: "c3" })], [RTW], 2)).toEqual({ angelegt: 0, geaendert: 0, ausgemustert: 0 });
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
    abgleichen(db, [lb({ id: "c3" })], [RTW], 1);
    expect(akte(db, "c3").hiorgId).toBe("");
    abgleichen(db, [lb({ id: "c3", hiorgId: "123K12345" })], [RTW], 2);
    const a = akte(db, "c3");
    expect(a.hiorgId).toBe("123K12345");
    geraetAendern(db, a.id, { ...a, hiorgId: "999K1", kurz: undefined }, { jetzt: 3, heute: HEUTE });
    expect(akte(db, "c3").hiorgId).toBe("123K12345");
  });

  it("im Lagerbuch gelöscht: die Akte bleibt ausgemustert stehen und lässt sich nicht löschen", () => {
    const db = testDb();
    abgleichen(db, [lb({ id: "c3" })], [RTW], 1);
    expect(planeAbgleich([{ ...akte(db, "c3"), lagerbuchId: "c3" }], [], [RTW]).ausmustern).toHaveLength(1);
    abgleichen(db, [], [RTW], 2);
    const a = akte(db, "c3");
    expect(a.aktiv).toBe(false);
    expect(() => geraetLoeschen(db, a.id)).toThrow(Abgelehnt);
  });

  it("Name, Ort und Fach bleiben beim Ändern in der Wartung, Art und Hinweise nicht", () => {
    const db = testDb();
    abgleichen(db, [lb({ id: "c3" })], [RTW], 1);
    const a = akte(db, "c3");
    geraetAendern(db, a.id, {
      gruppeId: a.gruppeId, artId: a.artId, name: "anders", hersteller: "corpuls", typ: "C3", seriennr: "", hiorgId: "", ortArt: "lager", ort: "Halle",
      fahrzeugId: null, fach: "", stunden: null, hinweise: "Akku laden", pruefanleitung: "",
    }, { jetzt: 2, heute: HEUTE });
    expect(akte(db, "c3")).toMatchObject({ name: "corpuls C3", ort: "RTW 83-1", fach: "Heck – Geräte", hersteller: "corpuls", hinweise: "Akku laden" });
  });

  it("die MTK geht zurück ins Lagerbuch: erst die erste Frist, nach dem Eintragen die neue", () => {
    const db = testDb();
    abgleichen(db, [lb({ id: "c3" })], [RTW], 1);
    expect(mtkFuerLagerbuch(db, HEUTE)).toEqual([{ lagerbuchId: "c3", faellig: "2027-03-01" }]);
    const a = akte(db, "c3");
    erledigtEintragen(db, a.id, { pruefartId: START.pruefart.mtk, am: "2026-12-10", stunden: null, wer: "Fachfirma", notiz: "" }, { jetzt: 5, heute: HEUTE, wer: "Gerätewart" });
    expect(mtkFuerLagerbuch(db, HEUTE)).toEqual([{ lagerbuchId: "c3", faellig: "2028-12-10" }]);
    geraetAktiv(db, a.id, false, { jetzt: 6, heute: HEUTE });
    expect(mtkFuerLagerbuch(db, HEUTE)).toEqual([]);
  });

  it("ohne MTK-Datum im Lagerbuch ist die MTK noch nie erledigt", () => {
    const db = testDb();
    abgleichen(db, [lb({ id: "aed", name: "AED", mtkFaellig: null })], [RTW], 1);
    expect(db.select().from(startfrist).all()).toEqual([]);
    expect(mtkFuerLagerbuch(db, HEUTE)).toEqual([]);
  });

  it("andere Geräte per Haken übernehmen, jedes nur einmal", () => {
    const db = testDb();
    const quelle = [
      lb({ id: "c3" }),
      lb({ id: "kochplatte", typ: "objekt", name: "Kochplatte", mtkFaellig: null, einheit: { name: "Betreuungslager", typ: "lager", fahrzeugId: null }, fachLabel: null }),
      lb({ id: "alt", typ: "objekt", name: "Alt", aktiv: false, mtkFaellig: null }),
    ];
    expect(uebernehmbare(db, quelle, [RTW]).map((g) => g.id)).toEqual(["kochplatte"]);
    const [id] = uebernehmen(db, ["kochplatte"], { gruppeId: START.gruppe.technik, artId: START.art.heizung }, quelle, [RTW], 1);
    expect(ladeGeraet(db, id, HEUTE)).toMatchObject({ name: "Kochplatte", ortArt: "lager", ort: "Betreuungslager", ausLagerbuch: true, gruppeId: START.gruppe.technik });
    expect(uebernehmbare(db, quelle, [RTW])).toEqual([]);
    expect(() => uebernehmen(db, ["kochplatte"], { gruppeId: START.gruppe.technik, artId: START.art.heizung }, quelle, [RTW], 2)).toThrow(Abgelehnt);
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
