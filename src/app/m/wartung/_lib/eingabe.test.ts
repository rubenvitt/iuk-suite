import { describe, expect, it } from "vitest";
import { feldFehlerAus, geraetEingabe, geraetNeuEingabe, planEingabe, pruefungEingabe, schrittEingabe } from "./eingabe";

const punkt = "3c4eb323-0000-4000-8000-000000000001";
const basis = { sendung: "3c4eb323-0000-4000-8000-000000000002", stunden: null, ergebnis: "mangel", notiz: "" } as const;

describe("pruefungEingabe", () => {
  it("weist einen doppelten Schritt ab", () => {
    const zweimal = [{ punktId: punkt, ok: false, text: "Riss" }, { punktId: punkt, ok: true, text: "" }];
    expect(pruefungEingabe.safeParse({ ...basis, antworten: zweimal }).success).toBe(false);
    expect(pruefungEingabe.safeParse({ ...basis, antworten: zweimal.slice(0, 1) }).success).toBe(true);
  });
});

describe("Schritte und Wartungsplan (IDA-520)", () => {
  const schritt = { id: punkt, text: "Updates" };
  it("ein Schritt hat ein Intervall oder einen Anlass, nie beides und nie nichts", () => {
    expect(schrittEingabe.safeParse({ ...schritt, monate: 3 }).success).toBe(true);
    expect(schrittEingabe.safeParse({ ...schritt, stunden: 100 }).success).toBe(true);
    expect(schrittEingabe.safeParse({ ...schritt, anlass: "einsatz" }).success).toBe(true);
    expect(schrittEingabe.safeParse(schritt).success).toBe(false);
    expect(schrittEingabe.safeParse({ ...schritt, monate: 3, anlass: "einsatz" }).success).toBe(false);
  });

  it("ein Plan nennt jeden Schritt nur einmal, und eine Materialkiste hat keine Betriebsstunden", () => {
    const plan = { name: "Laptop", ikone: "monitor", schritte: [{ ...schritt, monate: 3 }], pruefungen: [] };
    expect(planEingabe.safeParse(plan).success).toBe(true);
    expect(planEingabe.safeParse({ ...plan, schritte: [...plan.schritte, ...plan.schritte] }).success).toBe(false);
    expect(planEingabe.safeParse({ ...plan, kiste: true, stundenPflicht: true }).success).toBe(false);
  });
});

describe("Gerät", () => {
  const geraet = { gruppeId: punkt, name: "PC", hersteller: "", typ: "", seriennr: "", hiorgId: "", ortArt: "lager", ort: "Lager", stunden: null };
  it("beim Anlegen genau eins: ein Wartungsplan oder eine Vorlage", () => {
    expect(geraetNeuEingabe.safeParse({ ...geraet, artId: punkt }).success).toBe(true);
    expect(geraetNeuEingabe.safeParse({ ...geraet, vorlage: "computer" }).success).toBe(true);
    expect(geraetNeuEingabe.safeParse({ ...geraet, vorlage: "gibt-es-nicht" }).success).toBe(false);
    expect(geraetNeuEingabe.safeParse({ ...geraet, artId: punkt, vorlage: "computer" }).success).toBe(false);
    const nichts = geraetNeuEingabe.safeParse(geraet);
    expect(nichts.success ? null : feldFehlerAus(nichts.error)).toEqual({ artId: "Wähl einen Wartungsplan oder eine Vorlage." });
  });

  it("die Kurzadresse ist klein, kurz und keine Adresse der App", () => {
    const mit = (kurz: string) => geraetEingabe.safeParse({ ...geraet, artId: punkt, kurz });
    expect(mit(" AP01 ").data?.kurz).toBe("ap01");
    expect(mit("ap 01").success).toBe(false);
    expect(mit("geraete").success).toBe(false);
    expect(mit("x".repeat(25)).success).toBe(false);
  });
});
