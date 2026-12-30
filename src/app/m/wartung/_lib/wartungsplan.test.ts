import { describe, expect, it } from "vitest";
import type { Ereignis, LetzteErledigung } from "./fristen";
import { eigeneStaende, geraetSchritte, naechsterTermin, planJahr, schrittFaellig, umfang, vorschau, wartungAmGeraet, type PlanSchritt, type SchrittAbweichung } from "./wartungsplan";

const HEUTE = "2026-12-30";
const s = (id: string, monate: number | null, rest: Partial<PlanSchritt> = {}): PlanSchritt =>
  ({ id, text: id, hinweis: "", monate, stunden: null, anlass: null, seit: null, ...rest });
const PLAN = [s("updates", 3), s("schutz", 6), s("konten", 12)];

interface Lage { start?: string; stunden?: number | null; letzte?: Record<string, string | Partial<LetzteErledigung>>; ab?: SchrittAbweichung[]; eigene?: PlanSchritt[]; einsatz?: Ereignis | null }
function am(plan: PlanSchritt[], { start = "2026-01-01", stunden = null, letzte = {}, ab = [], eigene = [], einsatz = null }: Lage = {}) {
  const l = geraetSchritte(plan, eigene, ab, (id) => {
    const x = letzte[id];
    return x === undefined ? null : { am: "", stunden: null, zeit: 0, ...(typeof x === "string" ? { am: x } : x) };
  }, { start, stunden, heute: HEUTE, anlaesse: { einsatz, rueckkehr: null } });
  return { l, wartung: eigeneStaende(l, false, HEUTE)[0], alle: eigeneStaende(l, false, HEUTE) };
}

describe("ein Termin aus vielen Intervallen (IDA-520)", () => {
  it("Vierteljahr, Halbjahr und Jahr fallen zusammen, wenn sie in 30 Tagen liegen", () => {
    const { wartung } = am(PLAN, { letzte: { updates: "2026-10-05", schutz: "2026-07-10", konten: "2026-01-20" } });
    expect(wartung).toMatchObject({ faelligAm: "2027-01-05", stufe: "bald", schritte: ["updates", "schutz", "konten"], umfang: "Vierteljahr, Halbjahr und Jahr" });
  });

  it("was später dran ist, kommt nicht mit", () => {
    const { wartung } = am(PLAN, { letzte: { updates: "2026-10-05", schutz: "2026-10-05", konten: "2026-10-05" } });
    expect(wartung).toMatchObject({ faelligAm: "2027-01-05", schritte: ["updates"], umfang: "Vierteljahr" });
  });

  it("überfällig zieht mit, was bis in 30 Tagen ab heute dran ist", () => {
    const { wartung } = am(PLAN, { letzte: { updates: "2026-06-01", schutz: "2026-07-20", konten: "2026-06-01" } });
    expect(wartung).toMatchObject({ faelligAm: "2026-09-01", stufe: "ueberfaellig", schritte: ["updates", "schutz"] });
  });

  it("nie erledigt zählt ab dem Tag, an dem das Gerät da ist, nicht sofort überfällig", () => {
    const { l, wartung } = am(PLAN, { start: HEUTE });
    expect(l.map((x) => x.faelligAm)).toEqual(["2027-03-30", "2027-06-30", "2027-12-30"]);
    expect(wartung.stufe).toBe("ok");
  });

  it("ein neuer Schritt und ein kürzeres Intervall machen nie rückwirkend überfällig", () => {
    expect(schrittFaellig({ monate: 3, stunden: null, seit: "2026-12-30" }, null, "2025-01-01")).toBe("2027-03-30");
    expect(schrittFaellig({ monate: 3, stunden: null, seit: "2026-12-30" }, { am: "2026-02-01" }, "2025-01-01")).toBe("2026-12-30");
    expect(schrittFaellig({ monate: 3, stunden: null, seit: "2026-12-30" }, { am: "2026-11-01" }, "2025-01-01")).toBe("2027-02-01");
    // Wer danach selbst zu spät dran ist, bleibt überfällig.
    expect(schrittFaellig({ monate: 3, stunden: null, seit: "2026-01-01" }, { am: "2026-02-01" }, "2025-01-01")).toBe("2026-05-01");
  });

  it("nach Betriebsstunden: die Grenze zählt, sobald sie erreicht ist", () => {
    const plan = [s("oel", null, { stunden: 100 }), s("sicht", 12)];
    const letzte = { oel: { am: "2026-10-01", stunden: 300 }, sicht: "2026-10-01" };
    expect(am(plan, { stunden: 310, letzte }).wartung).toMatchObject({ faelligAm: "2027-10-01", stufe: "ok", schritte: ["sicht"] });
    expect(am(plan, { stunden: 385, letzte }).wartung).toMatchObject({ stufe: "bald", schritte: ["oel"], umfang: "100 Betriebsstunden" });
    expect(am(plan, { stunden: 405, letzte }).wartung).toMatchObject({ stufe: "ueberfaellig", schritte: ["oel"] });
  });

  it("ein Gerät weicht ab: weggelassen, eigenes Intervall, eigener Schritt", () => {
    const { l, wartung } = am(PLAN, {
      letzte: { updates: "2026-12-01", konten: "2026-12-01" }, eigene: [s("maus", 1, { seit: "2026-12-01" })],
      ab: [{ schrittId: "schutz", an: false, monate: null, stunden: null, seit: null }, { schrittId: "updates", an: true, monate: 1, stunden: null, seit: "2026-12-01" }],
    });
    expect(l.map((x) => [x.id, x.an, x.nurHier, x.abweichend, x.monate])).toEqual([
      ["updates", true, false, true, 1], ["schutz", false, false, false, 6], ["konten", true, false, false, 12], ["maus", true, true, false, 1],
    ]);
    expect(wartung.schritte).toEqual(["updates", "maus"]);
  });
});

describe("vor und nach dem Einsatz (IDA-369)", () => {
  const plan = [s("updates", 3), s("akku", null, { anlass: "einsatz" })];
  const einsatz = { am: "2026-12-29", zeit: 2000 };
  it("fällig nach dem Vermerk, bis abgehakt; nachgetragen mit einem Tag davor zählt nicht", () => {
    const vorher = (lage: Lage) => am(plan, lage).alle.find((f) => f.vorlage.id === "einsatz")!;
    expect(vorher({})).toMatchObject({ stufe: "ok", text: "vor jeder Verwendung" });
    expect(vorher({ einsatz })).toMatchObject({ stufe: "ueberfaellig", text: "eingesetzt am 29.12.2026", schritte: ["akku"] });
    expect(vorher({ einsatz, letzte: { akku: { am: "2026-12-29", zeit: 1000 } } }).stufe).toBe("ueberfaellig");
    expect(vorher({ einsatz, letzte: { akku: { am: "2026-12-29", zeit: 3000 } } }).stufe).toBe("ok");
    expect(vorher({ einsatz, letzte: { akku: { am: "2026-12-28", zeit: 3000 } } }).stufe).toBe("ueberfaellig");
  });

  it("am Gerät läuft die gewünschte Wartung, sonst die auf Anlass, sonst die nach Plan", () => {
    const ruhig = am(plan).alle;
    const offen = am(plan, { einsatz }).alle;
    expect(wartungAmGeraet(ruhig)?.vorlage.id).toBe("wartung");
    expect(wartungAmGeraet(offen)?.vorlage.id).toBe("einsatz");
    expect(wartungAmGeraet(offen, "wartung")?.vorlage.id).toBe("wartung");
    expect(wartungAmGeraet(offen, "rueckkehr")).toBeNull();
    // Ein Link von vor IDA-520 trägt die Kennung einer Prüfart.
    expect(wartungAmGeraet(ruhig, "d06ab9f8-8d7d-55c8-a1ab-17e081c17795")?.vorlage.id).toBe("wartung");
  });
});

describe("Wartungsjahr und Wörter", () => {
  it("das Jahr nach Plan", () => {
    expect(planJahr(PLAN).map((t) => [t.titel, t.schritte.length])).toEqual([["3 Monate", 1], ["6 Monate", 2], ["9 Monate", 1], ["1 Jahr", 3]]);
    expect(planJahr([s("oel", null, { stunden: 100 })])).toEqual([]);
  });

  it("die Vorschau eines Geräts läuft zwölf Monate", () => {
    const { l } = am(PLAN, { letzte: { updates: "2026-12-30", schutz: "2026-12-30", konten: "2026-12-30" } });
    expect(vorschau(l, HEUTE).map((t) => [t.titel, t.schritte.length])).toEqual([["30.03.27", 1], ["30.06.27", 2], ["30.09.27", 1], ["30.12.27", 3]]);
  });

  it("Umfang", () => {
    expect(umfang([{ monate: 12, stunden: null }, { monate: 3, stunden: null }, { monate: 3, stunden: null }])).toBe("Vierteljahr und Jahr");
    expect(umfang([{ monate: 18, stunden: null }, { monate: 36, stunden: null }])).toBe("18 Monate und 3 Jahre");
    expect(naechsterTermin([], HEUTE)).toBeNull();
  });
});
