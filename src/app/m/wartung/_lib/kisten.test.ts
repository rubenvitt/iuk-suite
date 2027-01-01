import { describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { eintrag, eintragSchritt, inhalt, mangel } from "../_db/schema";
import { entnehmen } from "./ausleihe";
import { unterwegsStand } from "./unterwegs";
import { ladeArten, ladeGeraet, ladeInhalt } from "./daten";
import { inhaltEingabe } from "./eingabe";
import { wartungFaelligkeiten } from "./faelligkeiten";
import {
  Abgelehnt, geraetAktiv, geraetAnlegen, geraetPlanSpeichern, inhaltSpeichern, inhaltStand, neueId, planSpeichern,
  pruefungAbschliessen, ungepushteAusfaelle,
} from "./schreiben";
import { START } from "./startbestand";
import { ladeAmGeraet } from "./telefon";
import { testDb } from "./testDb";

const HEUTE = "2026-11-03";
const K = { jetzt: Date.UTC(2026, 10, 3, 10), heute: HEUTE, wer: "Helfer A" };
const basis = { hersteller: "", typ: "", seriennr: "", hiorgId: "", ortArt: "lager" as const, ort: "Lager I&K, Regal 1", fahrzeugId: null, fach: "", stunden: null, hinweise: "", pruefanleitung: "" };

function mitKiste() {
  const db = testDb();
  const id = geraetAnlegen(db, { ...basis, vorlage: null, gruppeId: START.gruppe.iuk, artId: START.art.kiste, name: "I&K-Kiste 1" }, K);
  inhaltSpeichern(db, id, [
    { id: null, text: "HDMI-Kabel 2 m", soll: 3, bemerkung: "" },
    { id: null, text: "USB-C-Hub", soll: 2, bemerkung: "im Beutel" },
  ]);
  return { db, id, liste: ladeInhalt(db, id) };
}

type Liste = ReturnType<typeof ladeInhalt>;
/** Eine Zählung: `fehlt` nennt die Positionen (Index → Text), die fehlen; gezählt gegen die angezeigte Menge. */
const zaehlung = (liste: Liste, fehlt: Record<number, string> = {}) =>
  liste.map((p, i) => ({ punktId: p.id, ok: !(i in fehlt), text: fehlt[i] ?? "", soll: p.soll, punkt: p.text, hinweis: p.bemerkung }));
const zaehle = (db: ReturnType<typeof testDb>, id: string, liste: Liste, fehlt: Record<number, string> = {}) =>
  pruefungAbschliessen(db, id, {
    sendung: neueId(), stunden: null, ergebnis: Object.keys(fehlt).length ? "mangel" : "ok", notiz: "", antworten: zaehlung(liste, fehlt),
  }, new Map(), K);
const offen = (db: ReturnType<typeof testDb>, id: string) =>
  db.select().from(mangel).where(and(eq(mangel.geraetId, id), isNull(mangel.behobenAm))).all();

describe("Materialkisten (IDA-335)", () => {
  it("die Migration bringt den Plan „Materialkisten“ mit, durchgezählt wird jedes Vierteljahr", () => {
    const a = ladeArten(testDb()).find((x) => x.id === START.art.kiste)!;
    expect(a).toMatchObject({ name: "Materialkisten", einzahl: "Materialkiste", kiste: true, pruefungen: [] });
    expect(a.schritte.map((s) => [s.text, s.monate])).toEqual([["Durchzählen", 3]]);
  });

  it("Inhaltsliste: bestehende Positionen behalten ihre Kennung, Reihenfolge wie übergeben", () => {
    const { db, id, liste } = mitKiste();
    inhaltSpeichern(db, id, [
      { id: liste[1].id, text: "USB-C-Hub", soll: 1, bemerkung: "" },
      { id: null, text: "Kaltgerätekabel", soll: 4, bemerkung: "" },
    ]);
    const neu = ladeInhalt(db, id);
    expect(neu.map((p) => [p.text, p.soll])).toEqual([["USB-C-Hub", 1], ["Kaltgerätekabel", 4]]);
    expect(neu[0].id).toBe(liste[1].id);
    expect(db.select().from(inhalt).where(eq(inhalt.id, liste[0].id)).get()).toBeUndefined();
  });

  it("Inhaltsliste nur an einer Materialkiste, Menge mindestens 1", () => {
    const db = testDb();
    const heizung = geraetAnlegen(db, { ...basis, vorlage: null, gruppeId: START.gruppe.technik, artId: START.art.heizung, name: "Zeltheizung" }, K);
    expect(() => inhaltSpeichern(db, heizung, [{ id: null, text: "Kabel", soll: 1, bemerkung: "" }])).toThrow(/Nur eine Materialkiste/);
    expect(inhaltEingabe.safeParse([{ id: null, text: "Kabel", soll: 0, bemerkung: "" }]).success).toBe(false);
    expect(inhaltEingabe.safeParse([{ id: null, text: " ", soll: 1, bemerkung: "" }]).success).toBe(false);
  });

  it("am Gerät ist die Inhaltsliste die Checkliste, mit Soll-Menge und Bemerkung", () => {
    const { db, id, liste } = mitKiste();
    const am = ladeAmGeraet(db, id, HEUTE)!;
    expect(am.g.kiste).toBe(true);
    expect(am.checkliste).toEqual([
      { id: liste[0].id, text: "HDMI-Kabel 2 m", hinweis: "", soll: 3 },
      { id: liste[1].id, text: "USB-C-Hub", hinweis: "im Beutel", soll: 2 },
    ]);
  });

  it("Durchzählen: „fehlt“ braucht keinen Text und wird ein Mangel mit `fehlt`", () => {
    const { db, id, liste } = mitKiste();
    const sendung = neueId();
    const r = pruefungAbschliessen(db, id, {
      sendung, stunden: null, ergebnis: "mangel", notiz: "", antworten: zaehlung(liste, { 1: "" }),
    }, new Map(), K);
    expect(r.maengel).toBe(1);
    const m = db.select().from(mangel).where(eq(mangel.geraetId, id)).all();
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ text: "Fehlt: USB-C-Hub (Soll 2)", fehlt: true, inhaltId: liste[1].id, einsatzbereit: true });
    const e = db.select().from(eintrag).where(eq(eintrag.id, sendung)).get()!;
    expect(e.titel).toBe("Durchzählen");
    expect(JSON.parse(e.antworten!)).toEqual([{ text: "3 × HDMI-Kabel 2 m", ok: true }, { text: "2 × USB-C-Hub", ok: false }]);
    const g = ladeGeraet(db, id, HEUTE)!;
    expect(g).toMatchObject({ zustand: "mangel", fehlend: 1 });
  });

  it("Durchzählen: ein Text kommt an den Mangel, eine leere Liste und eine geänderte werden abgewiesen", () => {
    const { db, id, liste } = mitKiste();
    expect(() => pruefungAbschliessen(db, id, {
      sendung: neueId(), stunden: null, ergebnis: "ok", notiz: "", antworten: zaehlung(liste).slice(0, 1),
    }, new Map(), K)).toThrow(/Inhaltsliste hat sich geändert/);
    zaehle(db, id, liste, { 0: "nur 2 da" });
    expect(db.select().from(mangel).where(eq(mangel.geraetId, id)).get()!.text).toBe("Fehlt: HDMI-Kabel 2 m (Soll 3) – nur 2 da");

    const leer = geraetAnlegen(db, { ...basis, vorlage: null, gruppeId: START.gruppe.iuk, artId: START.art.kiste, name: "Leere Kiste" }, K);
    expect(() => pruefungAbschliessen(db, leer, { sendung: neueId(), stunden: null, ergebnis: "ok", notiz: "", antworten: [] }, new Map(), K))
      .toThrow(Abgelehnt);
  });

  it("„Was steht an“: eine Kiste mit Fehlendem erscheint als „Kiste unvollständig“", () => {
    const { db, id, liste } = mitKiste();
    const jetzt = new Date(K.jetzt);
    expect(wartungFaelligkeiten(jetzt, db).filter((f) => f.art === "Kiste unvollständig")).toEqual([]);
    zaehle(db, id, liste, { 0: "", 1: "" });
    const f = wartungFaelligkeiten(jetzt, db).filter((x) => x.art === "Kiste unvollständig");
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ titel: "I&K-Kiste 1", zustand: "2 Positionen fehlen", dringlichkeit: "bald", pfad: `/geraete/${id}` });
    // Gerade durchgezählt: das Durchzählen selbst steht nicht an.
    expect(wartungFaelligkeiten(jetzt, db).some((x) => x.id.startsWith(`frist:${id}`))).toBe(false);
  });

  it("je Position ein offener Fehlt-Mangel; wieder vollständig gezählt ist er behoben", () => {
    const { db, id, liste } = mitKiste();
    expect(zaehle(db, id, liste, { 1: "" }).maengel).toBe(1);
    expect(zaehle(db, id, liste, { 1: "immer noch weg" }).maengel).toBe(0);
    expect(offen(db, id)).toMatchObject([{ text: "Fehlt: USB-C-Hub (Soll 2) – immer noch weg" }]);
    zaehle(db, id, liste, { 1: "" });
    expect(offen(db, id)).toMatchObject([{ text: "Fehlt: USB-C-Hub (Soll 2) – immer noch weg" }]);
    expect(ladeGeraet(db, id, HEUTE)!.fehlend).toBe(1);
    expect(zaehle(db, id, liste, { 0: "" }).maengel).toBe(1);
    expect(offen(db, id).map((m) => m.inhaltId)).toEqual([liste[0].id]);
    expect(db.select().from(eintrag).where(and(eq(eintrag.geraetId, id), eq(eintrag.typ, "behoben"))).all().map((e) => e.titel))
      .toEqual(["Wieder vollständig"]);
  });

  it("fehlt eine Position weiter und ist die Kiste nicht einsatzbereit, gilt das für den alten Mangel; ein Foto dazu geht weg", () => {
    const { db, id, liste } = mitKiste();
    zaehle(db, id, liste, { 1: "" });
    const spaeter = { ...K, jetzt: K.jetzt + 60_000 };
    const foto = neueId();
    const r = pruefungAbschliessen(db, id, {
      sendung: neueId(), stunden: null, ergebnis: "defekt", notiz: "", antworten: zaehlung(liste, { 1: "" }),
    }, new Map([[liste[1].id, foto]]), spaeter);
    expect(r).toEqual({ maengel: 0, ungenutzteFotos: [foto] });
    expect(offen(db, id)).toMatchObject([{ inhaltId: liste[1].id, einsatzbereit: false, gemeldetAm: K.jetzt, herabgestuftAm: spaeter.jetzt }]);
    // Gemeldet wurde der Mangel vor `seit`, nicht einsatzbereit ist er erst jetzt: der Sofort-Push kommt.
    expect(ungepushteAusfaelle(db, spaeter.jetzt).map((m) => m.geraetId)).toEqual([id]);
  });

  it("eine inzwischen umbenannte Position macht die Zählung ungültig", () => {
    const { db, id, liste } = mitKiste();
    const angezeigt = zaehlung(liste);
    inhaltSpeichern(db, id, [{ ...liste[0], text: "HDMI-Kabel 5 m" }, liste[1]]);
    expect(() => pruefungAbschliessen(db, id, { sendung: neueId(), stunden: null, ergebnis: "ok", notiz: "", antworten: angezeigt }, new Map(), K))
      .toThrow(/Inhaltsliste hat sich geändert/);
  });

  it("eine inzwischen geänderte Bemerkung macht die Zählung ungültig", () => {
    const { db, id, liste } = mitKiste();
    const angezeigt = zaehlung(liste);
    inhaltSpeichern(db, id, [liste[0], { ...liste[1], bemerkung: "im Fach links" }]);
    expect(() => pruefungAbschliessen(db, id, { sendung: neueId(), stunden: null, ergebnis: "ok", notiz: "", antworten: angezeigt }, new Map(), K))
      .toThrow(/Inhaltsliste hat sich geändert/);
  });

  it("eine inzwischen geänderte Soll-Menge macht die Zählung ungültig", () => {
    const { db, id, liste } = mitKiste();
    const angezeigt = zaehlung(liste);
    inhaltSpeichern(db, id, [{ ...liste[0], soll: 5 }, liste[1]]);
    expect(() => pruefungAbschliessen(db, id, { sendung: neueId(), stunden: null, ergebnis: "ok", notiz: "", antworten: angezeigt }, new Map(), K))
      .toThrow(/Inhaltsliste hat sich geändert/);
    expect(() => pruefungAbschliessen(db, id, {
      sendung: neueId(), stunden: null, ergebnis: "ok", notiz: "", antworten: angezeigt.map((a) => ({ punktId: a.punktId, ok: a.ok, text: a.text })),
    }, new Map(), K)).toThrow(/Inhaltsliste hat sich geändert/);
  });

  it("eine entfernte Position lässt ihren Mangel stehen, ohne Bezug", () => {
    const { db, id, liste } = mitKiste();
    zaehle(db, id, liste, { 1: "" });
    inhaltSpeichern(db, id, [liste[0]]);
    expect(offen(db, id)).toMatchObject([{ fehlt: true, inhaltId: null }]);
    // Offen bleibt er, „Kiste unvollständig“ zählt ihn aber nicht mehr: Durchzählen könnte ihn nie beheben.
    expect(ladeGeraet(db, id, HEUTE)).toMatchObject({ offeneMaengel: 1, fehlend: 0 });
  });

  it("Antworten zu einer inzwischen entfernten Position machen die Zählung ungültig", () => {
    const { db, id, liste } = mitKiste();
    const angezeigt = zaehlung(liste);
    inhaltSpeichern(db, id, [liste[0]]);
    expect(() => pruefungAbschliessen(db, id, { sendung: neueId(), stunden: null, ergebnis: "ok", notiz: "", antworten: angezeigt }, new Map(), K))
      .toThrow(/Inhaltsliste hat sich geändert/);
  });

  it("ein umbenannter Inhalt behebt den Fehlt-Mangel der alten Position nicht", () => {
    const { db, id, liste } = mitKiste();
    zaehle(db, id, liste, { 1: "" });
    inhaltSpeichern(db, id, [liste[0], { ...liste[1], text: "USB-C-Dock" }]);
    expect(offen(db, id)).toMatchObject([{ fehlt: true, inhaltId: null }]);
    expect(zaehle(db, id, ladeInhalt(db, id)).maengel).toBe(0);
    expect(offen(db, id)).toHaveLength(1);
    // Nur der Wortlaut zählt: Menge oder Bemerkung geändert, bleibt der Bezug.
    zaehle(db, id, ladeInhalt(db, id), { 0: "" });
    inhaltSpeichern(db, id, [{ ...liste[0], soll: 4, bemerkung: "neu" }, ladeInhalt(db, id)[1]]);
    expect(offen(db, id).filter((m) => m.inhaltId === liste[0].id)).toHaveLength(1);
  });

  it("der Plan einer Materialkiste braucht ein Intervall nach Monaten und kennt weder Betriebsstunden noch „vor Verwendung“", () => {
    const db = testDb();
    const schritt = { id: neueId(), text: "Durchzählen", hinweis: "", monate: 3, stunden: null, anlass: null };
    const speichern = (...schritte: (Omit<typeof schritt, "monate" | "stunden" | "anlass"> & { monate: number | null; stunden: number | null; anlass: "einsatz" | "rueckkehr" | null })[]) =>
      planSpeichern(db, neueId(), { name: "Kisten", ikone: "package", kiste: true, stundenPflicht: false, pruefungen: [], schritte }, null, K);
    expect(() => speichern()).toThrow(/Wie oft/);
    expect(() => speichern({ ...schritt, monate: null, anlass: "rueckkehr" })).toThrow(/Wie oft/);
    expect(() => speichern({ ...schritt, stunden: 50 })).toThrow(/keine Betriebsstunden/);
    expect(() => speichern(schritt, { ...schritt, id: neueId(), monate: null, anlass: "einsatz" })).toThrow(/vor Verwendung/);
    speichern(schritt, { ...schritt, id: neueId(), monate: null, anlass: "rueckkehr" });
  });

  it("auch am Gerät lässt sich das Durchzählen nicht abwählen, aber seltener machen", () => {
    const { db, id } = mitKiste();
    const [zaehlen] = ladeGeraet(db, id, HEUTE)!.schritte;
    expect(() => geraetPlanSpeichern(db, id, { schritte: [{ id: zaehlen.id, an: false, eigenes: null }] }, HEUTE)).toThrow(/Wie oft/);
    expect(() => geraetPlanSpeichern(db, id, { schritte: [{ id: zaehlen.id, an: true, eigenes: { monate: null, stunden: 100 } }] }, HEUTE)).toThrow(/Wie oft/);
    geraetPlanSpeichern(db, id, { schritte: [{ id: zaehlen.id, an: true, eigenes: { monate: 6, stunden: null } }] }, HEUTE);
    expect(ladeGeraet(db, id, HEUTE)!.staende[0].faelligAm).toBe("2027-05-03");
  });

  it("Zurückholen prüft den Plan der Kiste", () => {
    const { db, id } = mitKiste();
    const [zaehlen] = ladeGeraet(db, id, HEUTE)!.schritte;
    geraetAktiv(db, id, false, K);
    // Ausgemustert wird nicht geprüft, sonst ließe sich nichts richten.
    geraetPlanSpeichern(db, id, { schritte: [{ id: zaehlen.id, an: false, eigenes: null }] }, HEUTE);
    expect(() => geraetAktiv(db, id, true, K)).toThrow(/Wie oft/);
    expect(ladeGeraet(db, id, HEUTE)?.aktiv).toBe(false);
    geraetPlanSpeichern(db, id, { schritte: [] }, HEUTE);
    geraetAktiv(db, id, true, K);
    expect(ladeGeraet(db, id, HEUTE)?.aktiv).toBe(true);
  });

  it("eine inzwischen von jemand anderem geänderte Inhaltsliste wird nicht überschrieben", () => {
    const { db, id, liste } = mitKiste();
    const geoeffnet = inhaltStand(liste);
    inhaltSpeichern(db, id, [...liste, { id: null, text: "Mehrfachsteckdose", soll: 1, bemerkung: "" }], geoeffnet);
    expect(() => inhaltSpeichern(db, id, [liste[0]], geoeffnet)).toThrow(/inzwischen geändert/);
    expect(ladeInhalt(db, id).map((p) => p.text)).toEqual(["HDMI-Kabel 2 m", "USB-C-Hub", "Mehrfachsteckdose"]);
    inhaltSpeichern(db, id, [liste[0]], inhaltStand(ladeInhalt(db, id)));
    expect(ladeInhalt(db, id)).toHaveLength(1);
  });
});

describe("Durchzählen mit Unterwegs (IDA-372)", () => {
  const KN = { ...K, nutzer: "sub-a" };
  const entnimm = (db: ReturnType<typeof testDb>, id: string, ganz: boolean, positionen: { inhaltId: string; menge: number }[] = []) => {
    const sendung = neueId();
    entnehmen(db, id, { sendung, ganz, zweck: "", positionen }, KN);
    return sendung;
  };
  const mit = (liste: Liste, unterwegs: Record<number, number>) =>
    zaehlung(liste).map((a, i) => ({ ...a, unterwegs: unterwegs[i] ?? 0 }));
  const sende = (db: ReturnType<typeof testDb>, id: string, antworten: ReturnType<typeof mit>, rueckgabe?: string) =>
    pruefungAbschliessen(db, id, { sendung: neueId(), stunden: null, ergebnis: "ok", notiz: "", antworten, rueckgabe }, new Map(), K);

  it("2 Kabel unterwegs, alles andere da: in Ordnung ohne Mangel", () => {
    const { db, id, liste } = mitKiste();
    entnimm(db, id, false, [{ inhaltId: liste[0].id, menge: 2 }]);
    expect(sende(db, id, mit(liste, { 0: 2 })).maengel).toBe(0);
    expect(offen(db, id)).toHaveLength(0);
  });

  it("veralteter Unterwegs-Stand wird abgelehnt", () => {
    const { db, id, liste } = mitKiste();
    entnimm(db, id, false, [{ inhaltId: liste[0].id, menge: 2 }]);
    expect(() => sende(db, id, mit(liste, {}))).toThrow(/neu durchzählen/);
  });

  it("ganze Kiste unterwegs sperrt das Durchzählen", () => {
    const { db, id, liste } = mitKiste();
    entnimm(db, id, true);
    expect(() => sende(db, id, mit(liste, {}))).toThrow(/unterwegs seit \d\d\.\d\d\. Durchzählen/);
  });

  it("zweites Telefon: schon zurückgelegte Rückgabe meldet „inzwischen zurückgelegt“, eine fremde Kennung bleibt ungültig", () => {
    const { db, id, liste } = mitKiste();
    const ent = entnimm(db, id, true);
    sende(db, id, mit(liste, {}), ent);
    expect(() => sende(db, id, mit(liste, {}), ent)).toThrow(/schon zurückgelegt/);
    expect(() => sende(db, id, mit(liste, {}), neueId())).toThrow(/unvollständig/);
  });

  it("Rückgabe der ganzen Kiste zählt als Prüfung", () => {
    const { db, id, liste } = mitKiste();
    const ent = entnimm(db, id, true);
    sende(db, id, mit(liste, {}), ent);
    expect(unterwegsStand(db, id).ganz).toBeNull();
    const e = db.select().from(eintrag).where(and(eq(eintrag.geraetId, id), eq(eintrag.typ, "pruefung"))).get()!;
    expect(e.am).toBe(HEUTE);
    expect(db.select().from(eintragSchritt).where(eq(eintragSchritt.eintragId, e.id)).all()).toHaveLength(1);
  });

  it("Rückgabe mit fremder ID wird abgelehnt", () => {
    const { db, id, liste } = mitKiste();
    entnimm(db, id, true);
    expect(() => sende(db, id, mit(liste, {}), neueId())).toThrow(Abgelehnt);
  });
});
