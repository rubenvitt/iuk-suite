import { describe, expect, it } from "vitest";
import {
  fachSchluessel, faecherImLaufweg, lageText, lagekarte, lagenAlsListe, lagenAusListe, laufwegFolge, laufwegFolgeMitPlan, nachLaufweg,
  type FachLage,
} from "./laufweg";

const lagen = (eintraege: [string, FachLage][]) =>
  new Map(eintraege.map(([name, lage]) => [fachSchluessel(name), lage]));

const RTW = lagen([
  ["G1", { seite: "links", reihenfolge: 1 }],
  ["G2", { seite: "links", reihenfolge: 2 }],
  ["Heck", { seite: "heck", reihenfolge: 1 }],
  ["G4", { seite: "rechts", reihenfolge: 1 }],
  ["G5", { seite: "rechts", reihenfolge: 2 }],
  ["Schrank", { seite: "innen", reihenfolge: 1 }],
  ["Notfallrucksack", { seite: "tragbar", reihenfolge: 1 }],
]);

describe("Laufweg (IDA-441)", () => {
  it("läuft links nach vorn-hinten, Heck, rechts von hinten nach vorn, innen, tragbar", () => {
    const labels = ["Notfallrucksack", "G4", "Schrank", "G1", "G5", "Heck", "G2"];
    expect(faecherImLaufweg(labels, RTW))
      .toEqual(["G1", "G2", "Heck", "G5", "G4", "Schrank", "Notfallrucksack"]);
  });

  it("stellt Fächer ohne Lage dahinter, natürlich sortiert", () => {
    expect(faecherImLaufweg(["Fach 10", "G2", "Fach 2", "G1"], RTW))
      .toEqual(["G1", "G2", "Fach 2", "Fach 10"]);
  });

  it("ohne Fachplan ist es die alte Fachfolge", () => {
    expect(faecherImLaufweg(["Fach 10", "Fach 2", "Fach 1"], new Map()))
      .toEqual(["Fach 1", "Fach 2", "Fach 10"]);
  });

  it("findet das Fach unabhängig von Groß-/Kleinschreibung und Rand-Leerzeichen", () => {
    expect(laufwegFolge(RTW)(" g2 ", "Heck")).toBeLessThan(0);
  });

  it("kein Fach (null) kommt zuletzt", () => {
    const dinge = [
      { name: "AED", fachLabel: null },
      { name: "C3", fachLabel: "Schrank" },
      { name: "Absaugung", fachLabel: "G1" },
    ];
    expect(nachLaufweg(dinge, RTW).map((d) => d.name)).toEqual(["Absaugung", "C3", "AED"]);
  });

  it("ohne Plan neutral, wo vorher nicht nach Fach sortiert wurde", () => {
    expect(laufwegFolgeMitPlan(new Map())("Z", "A")).toBe(0);
    expect(laufwegFolgeMitPlan(RTW)("G2", "G1")).toBeGreaterThan(0);
  });

  it("schreibt die Lage so, wie man sie am Fahrzeug sagt", () => {
    expect(lageText({ seite: "links", reihenfolge: 3 })).toBe("links, 3. Fach");
    expect(lageText({ seite: "tragbar", reihenfolge: 1 })).toBe("tragbar, 1. Fach");
  });

  it("die Lagekarte ordnet jede Seite nach Reihenfolge", () => {
    const karte = lagekarte([
      { name: "G2", seite: "links", reihenfolge: 2 },
      { name: "G1", seite: "links", reihenfolge: 1 },
      { name: "R", seite: "rechts", reihenfolge: 1 },
    ]);
    expect(karte.links.map((f) => f.name)).toEqual(["G1", "G2"]);
    expect(karte.rechts.map((f) => f.name)).toEqual(["R"]);
    expect(karte.heck).toEqual([]);
  });
});

describe("freie Fachfolge (IDA-476)", () => {
  it("folgt `schritt` vor dem alten Rundgang, und ohne `schritt` gilt der Rundgang", () => {
    const frei = new Map([
      ["innen", { seite: "innen" as const, reihenfolge: 1, schritt: 1 }],
      ["links 1", { seite: "links" as const, reihenfolge: 1, schritt: 3 }],
      ["heck", { seite: "heck" as const, reihenfolge: 1, schritt: 2 }],
    ]);
    expect(faecherImLaufweg(["links 1", "heck", "innen"], frei)).toEqual(["innen", "heck", "links 1"]);

    const alt = new Map([
      ["innen", { seite: "innen" as const, reihenfolge: 1 }],
      ["links 1", { seite: "links" as const, reihenfolge: 1 }],
    ]);
    expect(faecherImLaufweg(["innen", "links 1"], alt)).toEqual(["links 1", "innen"]);
  });

  it("trägt `schritt` über die RSC-Grenze", () => {
    const lagen = new Map([["a", { seite: "links" as const, reihenfolge: 2, schritt: 5 }]]);
    expect(lagenAusListe(lagenAlsListe(lagen))).toEqual(lagen);
  });
});
