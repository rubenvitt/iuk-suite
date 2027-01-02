import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DirectoryResult } from "@/core/directory";
import { artPruefart, checkpunkt, eintrag, eintragSchritt, geraet, geraetPruefart, geraetSchritt, inhalt, mangel, unterlage, verwalter } from "../_db/schema";
import { entnehmen, zuruecklegen } from "./ausleihe";
import { unterwegsStand } from "./unterwegs";
import { ladeArten, ladeInhalt, ladeGeraet, ladeKatalog, ladePruefarten } from "./daten";
import {
  Abgelehnt, erledigtEintragen, geraetAktiv, geraetAendern, geraetAnlegen, geraetLoeschen, geraetPlanSpeichern, gruppeLoeschen, gruppeSpeichern, mangelBeheben, mangelMelden,
  neueId, planAusVorlage, planLoeschen, planSpeichern, pruefartLoeschen, pruefartSpeichern, pruefungAbschliessen, schonGesendet, stundenEintragen,
  ungepushteAusfaelle, unterlageAnlegen, inhaltSpeichern,
} from "./schreiben";
import { merkePerson, verwalterHinzufuegen } from "./personen";
import { START } from "./startbestand";
import { VORLAGEN } from "./vorlagen";
import { testDb } from "./testDb";

const OHNE_VERZEICHNIS: DirectoryResult = { status: "unconfigured", people: [] };

const HEUTE = "2026-11-03";
const K = { jetzt: Date.UTC(2026, 10, 3, 10), heute: HEUTE, wer: "Helfer A" };

function mitStromerzeuger() {
  const db = testDb();
  const id = geraetAnlegen(db, {
    vorlage: null, gruppeId: START.gruppe.technik, artId: START.art.stromerzeuger, name: "Stromerzeuger 8 kVA", hersteller: "", typ: "", hinweise: "", pruefanleitung: "",
    seriennr: "", hiorgId: "", ortArt: "fahrzeug", ort: "GW-Technik", fahrzeugId: null, fach: "", stunden: 100,
  }, K);
  const punkte = db.select().from(checkpunkt).where(eq(checkpunkt.artId, START.art.stromerzeuger)).orderBy(checkpunkt.position).all();
  return { db, id, punkte };
}

/** Ein Plan so, wie ihn die Verwaltung wieder hinschickt. */
function planVon(db: ReturnType<typeof testDb>, id: string) {
  const a = ladeArten(db).find((x) => x.id === id)!;
  const katalog = ladeKatalog(db);
  return {
    stand: a.stand,
    plan: {
      name: a.name, ikone: a.ikone, stundenPflicht: a.stundenPflicht, kiste: a.kiste, schritte: a.schritte,
      pruefungen: a.pruefungen.map((p) => {
        const k = katalog.find((x) => x.id === p.pruefartId)!;
        return { id: k.id, name: k.name, wer: k.wer, monate: p.monate ?? k.monate, stunden: p.monate === null && p.stunden === null ? k.stunden : p.stunden };
      }),
    },
  };
}

const alleOk = (punkte: { id: string }[]) => punkte.map((p) => ({ punktId: p.id, ok: true, text: "" }));

describe("Prüfanleitung (IDA-372)", () => {
  it("speichert die Prüfanleitung am Gerät und liest sie zurück", () => {
    const db = testDb();
    const id = geraetAnlegen(db, {
      vorlage: null, gruppeId: START.gruppe.technik, artId: START.art.stromerzeuger, name: "X", hersteller: "", typ: "", hinweise: "",
      seriennr: "", hiorgId: "", ortArt: "lager", ort: "Lager", fahrzeugId: null, fach: "", stunden: null,
      pruefanleitung: "Kabel auf Knicke ansehen.\nAlles zählen.",
    }, K);
    expect(ladeGeraet(db, id, HEUTE)!.pruefanleitung).toBe("Kabel auf Knicke ansehen.\nAlles zählen.");
  });
});

describe("Startbestand", () => {
  it("bringt Wartungspläne mit Schritten und fremden Prüfungen mit", () => {
    const arten = ladeArten(testDb());
    expect(arten.map((a) => [a.name, a.schritte.length, a.pruefungen.map((p) => p.pruefartId)])).toEqual([
      ["Stromerzeuger", 8, [START.pruefart.wartung, START.pruefart.dguv]],
      ["Heizungen", expect.any(Number), [START.pruefart.heizsaison]],
      ["Akkus und Powerstationen", expect.any(Number), [START.pruefart.dguv]],
      ["IT und Netzwerk", expect.any(Number), [START.pruefart.dguv]],
      ["Materialkisten", 1, []],
      ["Medizingeräte", 0, [START.pruefart.mtk]],
      ["Trinkwasserschläuche", 4, []],
      // IDA-559: ohne Schritte und Takte, denn Kontrollen und Messungen führt das Lagerbuch.
      ["BZ-Geräte", 0, []],
      ["Sauerstoffflaschen", 0, []],
    ]);
    expect(arten[0].stundenPflicht).toBe(true);
    expect(new Set(arten[0].schritte.map((s) => s.monate))).toEqual(new Set([3]));
    expect(new Set(arten.find((a) => a.id === START.art.trinkwasserschlauch)!.schritte.map((s) => s.monate))).toEqual(new Set([6]));
  });

  it("im Katalog steht nur, was jemand anderes macht (IDA-520)", () => {
    expect(ladeKatalog(testDb()).map((p) => [p.id, p.name, p.wer, p.monate, p.stunden])).toEqual([
      [START.pruefart.wartung, "Wartung", "fachfirma", 12, 100],
      [START.pruefart.dguv, "Elektroprüfung (DGUV V3)", "elektrofachkraft", 12, null],
      [START.pruefart.heizsaison, "Wartung vor der Heizsaison", "fachfirma", 12, null],
      [START.pruefart.mtk, "Messtechnische Kontrolle (MTK)", "fachfirma", 24, null],
      [START.pruefart.stk, "Sicherheitstechnische Kontrolle (STK)", "fachfirma", 24, null],
    ]);
  });
});

describe("Prüfung am Gerät", () => {
  it("erkennt eine schon angekommene Sendung, nur am selben Gerät", () => {
    const { db, id, punkte } = mitStromerzeuger();
    const sendung = neueId();
    expect(schonGesendet(db, "pruefung", sendung, id)).toBeNull();
    pruefungAbschliessen(db, id, { sendung, stunden: 110, antworten: alleOk(punkte), ergebnis: "ok", notiz: "" }, new Map(), K);
    expect(schonGesendet(db, "pruefung", sendung, id)).toEqual({ maengel: 0 });
    expect(schonGesendet(db, "pruefung", sendung, neueId())).toBe("fremd");
    const m = neueId();
    mangelMelden(db, id, { id: m, text: "Riss", foto: false, einsatzbereit: true }, K);
    expect(schonGesendet(db, "mangel", m, id)).toEqual({ maengel: 1 });
    expect(schonGesendet(db, "pruefung", m, id)).toBeNull();
  });

  it("in Ordnung setzt die Frist und die Stunden", () => {
    const { db, id, punkte } = mitStromerzeuger();
    pruefungAbschliessen(db, id, { sendung: neueId(), stunden: 110, antworten: alleOk(punkte), ergebnis: "ok", notiz: "" }, new Map(), K);
    const g = ladeGeraet(db, id, HEUTE)!;
    expect(g.stunden).toBe(110);
    expect(g.zustand).toBe("ok");
    const wartung = g.staende.find((f) => f.vorlage.id === "wartung")!;
    expect(wartung).toMatchObject({ letzte: { am: HEUTE, stunden: 110, zeit: K.jetzt }, stufe: "ok", faelligAm: "2027-02-03" });
  });

  it("verlangt Stunden bei Pflicht und keinen Rückschritt, und mindestens ein Schritt ist erledigt", () => {
    const { db, id, punkte } = mitStromerzeuger();
    expect(() => pruefungAbschliessen(db, id, { sendung: neueId(), stunden: 110, antworten: alleOk(punkte).map((a) => ({ ...a, spaeter: true })), ergebnis: "ok", notiz: "" }, new Map(), K)).toThrow(/Mindestens ein Schritt/);
    expect(() => pruefungAbschliessen(db, id, { sendung: neueId(), stunden: null, antworten: alleOk(punkte), ergebnis: "ok", notiz: "" }, new Map(), K)).toThrow("Betriebsstunden fehlen.");
    expect(() => pruefungAbschliessen(db, id, { sendung: neueId(), stunden: 90, antworten: alleOk(punkte), ergebnis: "ok", notiz: "" }, new Map(), K)).toThrow(/Kleiner als der letzte Stand/);
  });

  it("„Heute nicht“ und was fehlt bleiben fällig, der Nachweis sagt es (IDA-520)", () => {
    const { db, id, punkte } = mitStromerzeuger();
    const sendung = neueId();
    const antworten = alleOk(punkte).slice(1).map((a, i) => (i === 0 ? { ...a, spaeter: true } : a));
    pruefungAbschliessen(db, id, { sendung, stunden: 110, antworten, ergebnis: "ok", notiz: "" }, new Map(), K);
    const g = ladeGeraet(db, id, HEUTE)!;
    expect(g.schritte.filter((s) => !s.letzte).map((s) => s.id)).toEqual([punkte[0].id, punkte[1].id]);
    expect(db.select().from(eintragSchritt).where(eq(eintragSchritt.eintragId, sendung)).all()).toHaveLength(punkte.length - 2);
    const nachweis = JSON.parse(db.select().from(eintrag).where(eq(eintrag.id, sendung)).get()!.antworten!) as { spaeter?: boolean }[];
    expect(nachweis.filter((x) => x.spaeter)).toHaveLength(1);
  });

  it("ein Punkt mit Mangel wird ein Mangel, mit Foto-Kennung; „In Ordnung“ geht dann nicht", () => {
    const { db, id, punkte } = mitStromerzeuger();
    const antworten = alleOk(punkte).map((a, i) => (i === 1 ? { ...a, ok: false, text: "Öl unter Minimum" } : a));
    expect(() => pruefungAbschliessen(db, id, { sendung: neueId(), stunden: 110, antworten, ergebnis: "ok", notiz: "" }, new Map(), K)).toThrow(/nicht „In Ordnung“/);
    const fotoId = neueId();
    const r = pruefungAbschliessen(db, id, { sendung: neueId(), stunden: 110, antworten, ergebnis: "mangel", notiz: "" }, new Map([[punkte[1].id, fotoId]]), K);
    expect(r.maengel).toBe(1);
    const m = db.select().from(mangel).where(eq(mangel.geraetId, id)).all();
    expect(m).toEqual([expect.objectContaining({ id: fotoId, text: "Ölstand: Öl unter Minimum", foto: true, einsatzbereit: true })]);
    expect(ladeGeraet(db, id, HEUTE)!.zustand).toBe("mangel");
  });

  it("nicht einsatzbereit ohne einzelnen Punkt braucht eine Bemerkung, die der Mangel wird", () => {
    const { db, id, punkte } = mitStromerzeuger();
    expect(() => pruefungAbschliessen(db, id, { sendung: neueId(), stunden: 110, antworten: alleOk(punkte), ergebnis: "defekt", notiz: "" }, new Map(), K)).toThrow(/Bemerkung/);
    pruefungAbschliessen(db, id, { sendung: neueId(), stunden: 110, antworten: alleOk(punkte), ergebnis: "defekt", notiz: "Springt nicht an" }, new Map(), K);
    expect(ladeGeraet(db, id, HEUTE)!.zustand).toBe("defekt");
    expect(ungepushteAusfaelle(db, 0)).toEqual([expect.objectContaining({ geraetId: id, gruppeId: START.gruppe.technik })]);
  });
});

describe("Verwaltung", () => {
  it("Wartung nach Stunden braucht den Stand und hebt ihn an", () => {
    const { db, id } = mitStromerzeuger();
    const pruefartId = START.pruefart.wartung;
    expect(() => erledigtEintragen(db, id, { pruefartId, am: HEUTE, stunden: null, wer: "", notiz: "" }, K)).toThrow(/Stundenintervall/);
    expect(() => erledigtEintragen(db, id, { pruefartId, am: "2026-11-04", stunden: 120, wer: "", notiz: "" }, K)).toThrow(/Zukunft/);
    expect(() => erledigtEintragen(db, id, { pruefartId: START.pruefart.heizsaison, am: HEUTE, stunden: 120, wer: "", notiz: "" }, K)).toThrow(/gilt für das Gerät nicht/);
    erledigtEintragen(db, id, { pruefartId, am: HEUTE, stunden: 120, wer: "Fachfirma", notiz: "Öl gewechselt" }, K);
    const g = ladeGeraet(db, id, HEUTE)!;
    expect(g.stunden).toBe(120);
    expect(g.staende.find((f) => f.vorlage.id === pruefartId)!.text).toBe("fällig 03.11.2027 oder in 100 h");
  });

  it("Stunden ablesen lehnt einen kleineren Stand ab", () => {
    const { db, id } = mitStromerzeuger();
    expect(() => stundenEintragen(db, id, 99, K)).toThrow(Abgelehnt);
    stundenEintragen(db, id, 130, K);
    expect(db.select().from(geraet).where(eq(geraet.id, id)).get()!.stunden).toBe(130);
    expect(db.select().from(eintrag).where(eq(eintrag.typ, "stunden")).all()).toHaveLength(1);
  });

  it("Stunden korrigieren (IDA-381): nach unten nur als Korrektur, und der Verlauf zeigt es", () => {
    const { db, id } = mitStromerzeuger();
    stundenEintragen(db, id, 2315, K);
    stundenEintragen(db, id, 232, K, undefined, true);
    expect(db.select().from(geraet).where(eq(geraet.id, id)).get()!.stunden).toBe(232);
    const e = db.select().from(eintrag).where(eq(eintrag.typ, "stunden")).all().map((x) => [x.titel, x.stunden, x.notiz]);
    expect(e).toEqual([["Betriebsstunden abgelesen", 2315, ""], ["Betriebsstunden korrigiert", 232, "Vorher 2315 h"]]);
    // Mit Korrektur, aber nicht kleiner: ein gewöhnliches Ablesen.
    stundenEintragen(db, id, 240, K, undefined, true);
    expect(db.select().from(eintrag).where(eq(eintrag.typ, "stunden")).all().at(-1)!.titel).toBe("Betriebsstunden abgelesen");
  });

  it("Stunden ablesen: dieselbe Sendung zweimal bucht einmal (IDA-358)", () => {
    const { db, id } = mitStromerzeuger();
    const sendung = neueId();
    stundenEintragen(db, id, 130, K, sendung);
    stundenEintragen(db, id, 130, K, sendung);
    const e = db.select().from(eintrag).where(eq(eintrag.typ, "stunden")).all();
    expect(e.map((x) => x.id)).toEqual([sendung]);
  });

  it("„Behoben“ setzt das Gerät zurück, wenn nichts anderes offen ist", () => {
    const { db, id } = mitStromerzeuger();
    const a = neueId();
    const b = neueId();
    mangelMelden(db, id, { id: a, text: "Tankdeckel", foto: false, einsatzbereit: true }, K);
    mangelMelden(db, id, { id: b, text: "Zündet nicht", foto: false, einsatzbereit: false }, K);
    expect(ladeGeraet(db, id, HEUTE)!.zustand).toBe("defekt");
    mangelBeheben(db, b, K);
    expect(ladeGeraet(db, id, HEUTE)!.zustand).toBe("mangel");
    expect(() => mangelBeheben(db, b, K)).toThrow(/schon behoben/);
    mangelBeheben(db, a, K);
    expect(ladeGeraet(db, id, HEUTE)!.zustand).toBe("ok");
  });

  it("Wartungsplan: Schritte behalten ihre Kennung, entfernte mit Verlauf lassen sich mit ihrem Stand zurückholen", () => {
    const { db, id, punkte } = mitStromerzeuger();
    pruefungAbschliessen(db, id, { sendung: neueId(), stunden: 110, antworten: alleOk(punkte), ergebnis: "ok", notiz: "" }, new Map(), K);
    const { plan, stand } = planVon(db, START.art.stromerzeuger);
    const neu = { id: neueId(), text: "Reservekanister erneuern", hinweis: "", monate: 12, stunden: null, anlass: null };
    const danach = planSpeichern(db, START.art.stromerzeuger, { ...plan, schritte: [neu, ...plan.schritte.slice(1)] }, stand, { ...K, heute: "2026-12-01" });
    let g = ladeGeraet(db, id, "2026-12-01")!;
    expect(g.schritte.map((s) => s.id)).toEqual([neu.id, ...plan.schritte.slice(1).map((s) => s.id)]);
    // Ein neuer Schritt zählt ab dem Tag, an dem er dazukam.
    expect(g.schritte[0]).toMatchObject({ seit: "2026-12-01", faelligAm: "2027-12-01" });
    planSpeichern(db, START.art.stromerzeuger, plan, danach, K);
    g = ladeGeraet(db, id, HEUTE)!;
    expect(g.schritte.find((s) => s.id === plan.schritte[0].id)!.letzte?.am).toBe(HEUTE);
    expect(db.select().from(checkpunkt).where(eq(checkpunkt.id, neu.id)).get()).toBeUndefined();
  });

  it("Wartungsplan: zwei Fenster überschreiben sich nicht, eine fremde Schrittkennung wird abgelehnt", () => {
    const db = testDb();
    const { plan, stand } = planVon(db, START.art.heizung);
    planSpeichern(db, START.art.heizung, { ...plan, name: "Zeltheizungen" }, stand, K);
    expect(() => planSpeichern(db, START.art.heizung, plan, stand, K)).toThrow(/inzwischen geändert/);
    const fremd = planVon(db, START.art.akku).plan.schritte[0];
    expect(() => planSpeichern(db, START.art.heizung, { ...plan, schritte: [fremd] }, undefined, K)).toThrow(Abgelehnt);
    expect(ladeArten(db).find((a) => a.id === START.art.heizung)!.name).toBe("Zeltheizungen");
  });

  it("jede Vorlage ergibt einen eigenen, änderbaren Plan; fremde Prüfungen landen im selben Katalog", () => {
    const db = testDb();
    const id = new Map(VORLAGEN.map((v) => [v.id, neueId()]));
    for (const v of VORLAGEN) planSpeichern(db, id.get(v.id)!, planAusVorlage(v.id), null, K);
    const arten = ladeArten(db);
    for (const v of VORLAGEN) {
      const a = arten.find((x) => x.id === id.get(v.id))!;
      expect([a.schritte.length, a.pruefungen.length, a.kiste]).toEqual([v.schritte.length, v.pruefungen.length, v.kiste]);
    }
    // „Elektroprüfung (DGUV V3)“ gab es schon: alle Pläne zeigen auf dieselbe.
    expect(ladeKatalog(db).filter((p) => p.name === "Elektroprüfung (DGUV V3)")).toHaveLength(1);
  });

  it("Gerät mit Vorlage anlegen: der Plan entsteht mit, die Kurzadresse kommt aus dem Namen und bleibt eindeutig", () => {
    const db = testDb();
    const neu = (name: string, plan: { artId: string | null; vorlage: string | null }, kurz?: string) => geraetAnlegen(db, {
      ...plan, gruppeId: START.gruppe.iuk, name, hersteller: "", typ: "", hinweise: "", pruefanleitung: "",
      seriennr: "", hiorgId: "", ortArt: "lager", ort: "Lager", fahrzeugId: null, fach: "", stunden: null, kurz,
    }, K);
    const a = ladeGeraet(db, neu("PC 01", { artId: null, vorlage: "computer" }), HEUTE)!;
    expect(a).toMatchObject({ kurz: "pc01", artEinzahl: "Computer" });
    expect(a.staende[0]).toMatchObject({ stufe: "ok", faelligAm: "2027-02-03" });
    const b = ladeGeraet(db, neu("PC 01", { artId: a.artId, vorlage: null }), HEUTE)!;
    expect(b.kurz).toBe("pc01-2");
    expect(() => neu("PC 03", { artId: a.artId, vorlage: null }, "pc01")).toThrow(/anderes Gerät/);
  });

  it("anderer Wartungsplan: alles zählt ab dem Wechsel, nichts ist sofort überfällig", () => {
    const { db, id } = mitStromerzeuger();
    geraetAendern(db, id, {
      gruppeId: START.gruppe.technik, artId: START.art.akku, name: "Powerstation", hersteller: "", typ: "", hinweise: "", pruefanleitung: "",
      seriennr: "", hiorgId: "", ortArt: "lager", ort: "Lager", fahrzeugId: null, fach: "", stunden: null,
    }, { jetzt: K.jetzt, heute: "2027-11-03" });
    expect(ladeGeraet(db, id, "2027-11-03")!.staende.find((f) => f.vorlage.id === "wartung")).toMatchObject({ faelligAm: "2028-02-03", stufe: "ok" });
  });

  it("Prüfung im Katalog ändern gilt an jedem Gerät ohne eigenes Intervall (IDA-368)", () => {
    const { db, id } = mitStromerzeuger();
    pruefartSpeichern(db, START.pruefart.dguv, { name: "Elektroprüfung (DGUV V3)", wer: "elektrofachkraft", monate: 24, stunden: null });
    expect(ladeGeraet(db, id, HEUTE)!.staende.find((f) => f.vorlage.id === START.pruefart.dguv)!.vorlage.monate).toBe(24);
  });

  it("eine geteilte Prüfung lässt sich nicht über einen einzelnen Plan umbenennen, ihr Intervall gilt dort", () => {
    const db = testDb();
    const { plan } = planVon(db, START.art.akku);
    const [dguv] = plan.pruefungen;
    expect(() => planSpeichern(db, START.art.akku, { ...plan, pruefungen: [{ ...dguv, name: "E-Check" }] }, undefined, K)).toThrow(/gibt es auch bei/);
    planSpeichern(db, START.art.akku, { ...plan, pruefungen: [{ ...dguv, monate: 6 }] }, undefined, K);
    const monate = (artId: string) => db.select().from(artPruefart).where(eq(artPruefart.pruefartId, dguv.id)).all().find((z) => z.artId === artId)!.monate;
    expect([monate(START.art.akku), monate(START.art.it)]).toEqual([6, null]);
  });

  it("Abweichungen am Gerät: gespeichert wird nur, was anders ist", () => {
    const { db, id, punkte } = mitStromerzeuger();
    const eigener = { id: neueId(), text: "Adapter für den ELW", hinweis: "", monate: 6, stunden: null, anlass: null };
    geraetPlanSpeichern(db, id, {
      schritte: punkte.map((p, i) => ({ id: p.id, an: i !== 0, eigenes: i === 1 ? { monate: 1, stunden: null } : null })),
      eigene: [eigener],
      pruefungen: [
        { id: START.pruefart.dguv, an: false, eigenes: null },
        { id: START.pruefart.wartung, an: true, eigenes: { monate: 24, stunden: null } },
        { id: START.pruefart.heizsaison, an: true, eigenes: null },
      ],
    }, HEUTE);
    const g = ladeGeraet(db, id, HEUTE)!;
    expect(g.schritte.map((s) => [s.an, s.monate, s.nurHier]).slice(0, 2)).toEqual([[false, 3, false], [true, 1, false]]);
    expect(g.schritte.at(-1)).toMatchObject({ id: eigener.id, nurHier: true, an: true });
    expect(g.staende.filter((f) => f.vorlage.wer !== "intern").map((f) => [f.vorlage.id, f.vorlage.monate, f.vorlage.stunden])).toEqual([
      [START.pruefart.wartung, 24, null], [START.pruefart.heizsaison, 12, null],
    ]);
    expect(g.plan.find((p) => p.pruefart.id === START.pruefart.dguv)).toMatchObject({ standard: true, an: false, vorlage: null });
    expect(db.select().from(geraetSchritt).all()).toHaveLength(2);
    expect(db.select().from(geraetPruefart).where(eq(geraetPruefart.geraetId, id)).all()).toHaveLength(3);
    expect(() => erledigtEintragen(db, id, { pruefartId: START.pruefart.dguv, am: HEUTE, stunden: null, wer: "", notiz: "" }, K)).toThrow(/gilt für das Gerät nicht/);
    expect(ladePruefarten(db).find((p) => p.id === START.pruefart.dguv)!.geraete).toBe(0);
    // Ein eigener Schritt gehört dem Gerät, nicht dem Plan; ein fehlender Teil der Eingabe bleibt, wie er ist.
    expect(ladeArten(db).find((a) => a.id === START.art.stromerzeuger)!.schritte).toHaveLength(punkte.length);
    geraetPlanSpeichern(db, id, { schritte: [] }, HEUTE);
    expect(ladeGeraet(db, id, HEUTE)!.schritte.filter((s) => !s.an || s.abweichend)).toEqual([]);
    expect(db.select().from(geraetPruefart).all()).toHaveLength(3);
  });

  it("Prüfung löschen: fällt aus Plänen und Geräten, der Verlauf behält den Namen", () => {
    const { db, id } = mitStromerzeuger();
    erledigtEintragen(db, id, { pruefartId: START.pruefart.dguv, am: HEUTE, stunden: null, wer: "Elektrofachbetrieb", notiz: "" }, K);
    pruefartLoeschen(db, START.pruefart.dguv);
    expect(db.select().from(artPruefart).where(eq(artPruefart.pruefartId, START.pruefart.dguv)).all()).toEqual([]);
    expect(ladeGeraet(db, id, HEUTE)!.staende.map((f) => f.vorlage.id)).not.toContain(START.pruefart.dguv);
    const e = db.select().from(eintrag).where(eq(eintrag.typ, "erledigt")).get()!;
    expect([e.pruefartId, e.titel]).toEqual([null, "Elektroprüfung (DGUV V3)"]);
  });

  it("Gruppen: Löschen nur ohne Geräte, die Verwalter gehen mit", () => {
    const { db } = mitStromerzeuger();
    expect(() => gruppeLoeschen(db, START.gruppe.technik)).toThrow(/noch Geräte/);
    const neu = gruppeSpeichern(db, null, { name: "Logistik" }, K.jetzt);
    merkePerson(db, "sub-1", "Verwalterin Logistik");
    verwalterHinzufuegen(db, neu, "sub-1", K.jetzt, OHNE_VERZEICHNIS);
    gruppeLoeschen(db, neu);
    expect(db.select().from(verwalter).all()).toEqual([]);
  });
});

describe("Endgültig löschen (IDA-372)", () => {
  const kiste = (db: ReturnType<typeof testDb>, artId: string = START.art.kiste) => {
    const id = geraetAnlegen(db, {
      vorlage: null, gruppeId: START.gruppe.iuk, artId, name: "Kiste", hersteller: "", typ: "", hinweise: "", pruefanleitung: "",
      seriennr: "", hiorgId: "", ortArt: "lager", ort: "Lager", fahrzeugId: null, fach: "", stunden: null,
    }, K);
    if (artId === START.art.kiste) inhaltSpeichern(db, id, [{ id: null, text: "Kabel", soll: 2, bemerkung: "" }]);
    return id;
  };

  it("löscht eine ausgemusterte Akte ohne Verlauf samt Inhalt und Unterlagen", () => {
    const db = testDb();
    const id = kiste(db);
    unterlageAnlegen(db, id, { id: "u-1", titel: "Plan", typ: "pdf", bytes: 10 }, K);
    geraetAktiv(db, id, false, K);
    expect(geraetLoeschen(db, id)).toEqual({ unterlagen: [{ id: "u-1", typ: "pdf" }] });
    expect(db.select().from(geraet).where(eq(geraet.id, id)).all()).toEqual([]);
    expect(db.select().from(inhalt).where(eq(inhalt.geraetId, id)).all()).toEqual([]);
    expect(db.select().from(unterlage).where(eq(unterlage.geraetId, id)).all()).toEqual([]);
  });

  it("aktive Akte wird abgelehnt", () => {
    const db = testDb();
    const id = kiste(db);
    expect(() => geraetLoeschen(db, id)).toThrow(/Nur ausgemusterte/);
  });

  it("Akte mit Verlauf wird abgelehnt", () => {
    const { db, id } = mitStromerzeuger();
    stundenEintragen(db, id, 120, K);
    geraetAktiv(db, id, false, K);
    expect(() => geraetLoeschen(db, id)).toThrow(/hat einen Verlauf/);
  });

  it("Akte mit offener oder geschlossener Entnahme oder mit Mangel wird abgelehnt", () => {
    const offene = () => {
      const db = testDb();
      const id = kiste(db);
      const patch = ladeInhalt(db, id)[0].id;
      entnehmen(db, id, { sendung: neueId(), ganz: false, zweck: "", positionen: [{ inhaltId: patch, menge: 1 }] }, { ...K, nutzer: "sub-a" });
      return { db, id, patch };
    };
    // offen: Ausmustern selbst ist gesperrt, also die Zeile direkt ausmustern
    const a = offene();
    a.db.update(geraet).set({ aktiv: false }).where(eq(geraet.id, a.id)).run();
    expect(() => geraetLoeschen(a.db, a.id)).toThrow(/hat einen Verlauf/);
    // geschlossen
    const b = offene();
    zuruecklegen(b.db, b.id, { entnahmeId: unterwegsStand(b.db, b.id).entnahmen[0].id, positionen: [{ positionId: unterwegsStand(b.db, b.id).entnahmen[0].positionen[0].id, zurueck: 1, fehlt: false, offen: 1 }] }, K);
    b.db.delete(eintrag).where(eq(eintrag.geraetId, b.id)).run();
    b.db.delete(mangel).where(eq(mangel.geraetId, b.id)).run();
    geraetAktiv(b.db, b.id, false, K);
    expect(() => geraetLoeschen(b.db, b.id)).toThrow(/hat einen Verlauf/);
    // Mangel
    const c = testDb();
    const cid = kiste(c);
    mangelMelden(c, cid, { id: neueId(), text: "Riss", foto: false, einsatzbereit: true }, K);
    c.delete(eintrag).where(eq(eintrag.geraetId, cid)).run();
    geraetAktiv(c, cid, false, K);
    expect(() => geraetLoeschen(c, cid)).toThrow(/hat einen Verlauf/);
  });

  it("löscht auch die Abweichungen und eigenen Schritte", () => {
    const db = testDb();
    const id = kiste(db);
    const [zaehlen] = ladeGeraet(db, id, HEUTE)!.schritte;
    geraetPlanSpeichern(db, id, {
      schritte: [{ id: zaehlen.id, an: true, eigenes: { monate: 6, stunden: null } }],
      eigene: [{ id: neueId(), text: "Deckel schmieren", hinweis: "", monate: 12, stunden: null, anlass: null }],
    }, HEUTE);
    expect(db.select().from(geraetSchritt).all()).toHaveLength(1);
    geraetAktiv(db, id, false, K);
    geraetLoeschen(db, id);
    expect(db.select().from(geraetSchritt).all()).toEqual([]);
    expect(db.select().from(checkpunkt).where(eq(checkpunkt.geraetId, id)).all()).toEqual([]);
  });

  it("danach lässt sich der Wartungsplan löschen", () => {
    const db = testDb();
    const artId = neueId();
    planSpeichern(db, artId, { name: "Leuchten", ikone: "fire", stundenPflicht: false, kiste: false, schritte: [], pruefungen: [] }, null, K);
    const id = kiste(db, artId);
    geraetAktiv(db, id, false, K);
    expect(() => planLoeschen(db, artId)).toThrow(Abgelehnt);
    geraetLoeschen(db, id);
    expect(() => planLoeschen(db, artId)).not.toThrow();
  });
});
