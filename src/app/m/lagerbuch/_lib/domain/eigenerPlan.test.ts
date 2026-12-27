import { describe, expect, it } from "vitest";
import { eigenerPlanName, eigenerPlanVorschlaege, planAusFaechern, planKopie, seiteAusName } from "./eigenerPlan";
import type { FachLage } from "./laufweg";

describe("seiteAusName", () => {
  it.each([
    ["Links vorn", "links"],
    ["Fach rechts 2", "rechts"],
    ["Heck – Geräte", "heck"],
    ["Notfallrucksack", "tragbar"],
    ["Absaugkoffer", "tragbar"],
    ["Fach 5 – Diagnostik", "innen"],
  ] as const)("%s → %s", (name, seite) => {
    expect(seiteAusName(name)).toBe(seite);
  });
});

describe("planKopie", () => {
  it("behält Lage und nummeriert den Laufweg ab 1 in der bisherigen Folge", () => {
    const kopie = planKopie([
      { name: "B", seite: "rechts", reihenfolge: 1, schritt: 7 },
      { name: "A", seite: "links", reihenfolge: 1, schritt: 3, kasten: { x: 2, y: 3, breite: 4, hoehe: 2 } },
    ]);
    expect(kopie).toEqual([
      { name: "A", seite: "links", reihenfolge: 1, schritt: 1, kasten: { x: 2, y: 3, breite: 4, hoehe: 2 } },
      { name: "B", seite: "rechts", reihenfolge: 1, schritt: 2, kasten: null },
    ]);
  });
});

describe("planAusFaechern", () => {
  it("übernimmt bekannte Lagen und legt den Rest nach dem Namen auf den nächsten freien Platz", () => {
    const lagen = new Map<string, FachLage>([["fach 1", { seite: "innen", reihenfolge: 1, schritt: 1 }]]);
    const plan = planAusFaechern(["Fach 1", "fach 1 ", "Heck", "Fach 2", "Fach 10"], lagen);
    expect(plan).toEqual([
      { name: "Fach 1", seite: "innen", reihenfolge: 1, schritt: 1 },
      { name: "Fach 2", seite: "innen", reihenfolge: 2, schritt: 2 },
      { name: "Fach 10", seite: "innen", reihenfolge: 3, schritt: 3 },
      { name: "Heck", seite: "heck", reihenfolge: 1, schritt: 4 },
    ]);
  });

  it("ohne Fächer gibt es keinen Plan", () => {
    expect(planAusFaechern([], new Map())).toEqual([]);
  });
});

describe("eigenerPlanVorschlaege", () => {
  const vorlage = {
    name: "RTW",
    faecher: [
      { name: "Fach 1", seite: "links" as const, reihenfolge: 1, schritt: 1 },
      { name: "Fach 2", seite: "rechts" as const, reihenfolge: 1, schritt: 2 },
    ],
  };

  it("bietet Kopie, Fächer der Einheit und leer", () => {
    const v = eigenerPlanVorschlaege({ vorlage, labels: ["Fach 1", "Rucksack"], lagen: new Map() });
    expect(v.map((x) => [x.art, x.titel])).toEqual([
      ["kopie", "Wie „RTW“"],
      ["faecher", "Aus den Fächern dieser Einheit"],
      ["leer", "Leer beginnen"],
    ]);
  });

  it("lässt den zweiten Vorschlag weg, wenn er der Kopie gleicht", () => {
    const lagen = new Map(vorlage.faecher.map((f) => [f.name.toLowerCase(), f]));
    const v = eigenerPlanVorschlaege({ vorlage, labels: ["Fach 1", "Fach 2"], lagen });
    expect(v.map((x) => x.art)).toEqual(["kopie", "leer"]);
  });

  it("ohne Vorlage und ohne Fächer bleibt nur leer", () => {
    expect(eigenerPlanVorschlaege({ vorlage: null, labels: [], lagen: new Map() }).map((x) => x.art)).toEqual(["leer"]);
  });
});

describe("eigenerPlanName", () => {
  it("nimmt den Namen der Einheit, sonst mit Zusatz", () => {
    expect(eigenerPlanName("RTW 1", new Set())).toBe("RTW 1");
    expect(eigenerPlanName("RTW 1", new Set(["rtw 1"]))).toBe("RTW 1 (eigener Plan)");
    expect(eigenerPlanName("RTW 1", new Set(["rtw 1", "rtw 1 (eigener plan)"]))).toBe("RTW 1 (eigener Plan) 2");
  });
});
