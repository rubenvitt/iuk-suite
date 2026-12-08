import { describe, expect, it } from "vitest";
import { pruefeStimmzettel } from "./stimmzettel";

const auswahl = { art: "auswahl" as const, kandidatenIds: ["a", "b", "c"], plaetze: 2 };
const einzeln = { art: "einzeln" as const, kandidatenIds: ["a", "b"], plaetze: 2 };

describe("pruefeStimmzettel – auswahl", () => {
  it("gültige Auswahl bis zur Platzzahl", () => {
    expect(pruefeStimmzettel({ art: "auswahl", gewaehlt: ["a"] }, auswahl)).toEqual({ art: "auswahl", gewaehlt: ["a"] });
    expect(pruefeStimmzettel({ art: "auswahl", gewaehlt: ["c", "a"] }, auswahl)).toEqual({ art: "auswahl", gewaehlt: ["c", "a"] });
  });
  it("zu viele Namen → null", () => {
    expect(pruefeStimmzettel({ art: "auswahl", gewaehlt: ["a", "b", "c"] }, auswahl)).toBeNull();
  });
  it("leere Auswahl → null", () => {
    expect(pruefeStimmzettel({ art: "auswahl", gewaehlt: [] }, auswahl)).toBeNull();
  });
  it("doppelte ID → null", () => {
    expect(pruefeStimmzettel({ art: "auswahl", gewaehlt: ["a", "a"] }, auswahl)).toBeNull();
  });
  it("unbekannte ID → null", () => {
    expect(pruefeStimmzettel({ art: "auswahl", gewaehlt: ["x"] }, auswahl)).toBeNull();
    expect(pruefeStimmzettel({ art: "auswahl", gewaehlt: ["__proto__"] }, auswahl)).toBeNull();
  });
  it("Enthaltung gültig", () => {
    expect(pruefeStimmzettel({ art: "auswahl", enthaltung: true }, auswahl)).toEqual({ art: "auswahl", enthaltung: true });
  });
  it("Enthaltung und Namen zugleich → null", () => {
    expect(pruefeStimmzettel({ art: "auswahl", enthaltung: true, gewaehlt: ["a"] }, auswahl)).toBeNull();
  });
  it("falsche Wahlart → null", () => {
    expect(pruefeStimmzettel({ art: "einzeln", je: { a: "ja", b: "ja", c: "ja" } }, auswahl)).toBeNull();
  });
  it("Fremdes → null, wirft nie", () => {
    for (const x of [null, undefined, 1, "a", [], {}, { art: "auswahl" }, { art: "auswahl", gewaehlt: [1] }, { art: "auswahl", enthaltung: "ja" }]) {
      expect(pruefeStimmzettel(x, auswahl)).toBeNull();
    }
  });
  it("überzählige Felder fallen weg", () => {
    expect(pruefeStimmzettel({ art: "auswahl", gewaehlt: ["a"], name: "Max" }, auswahl)).toEqual({ art: "auswahl", gewaehlt: ["a"] });
  });
});

describe("pruefeStimmzettel – einzeln", () => {
  it("je Person genau ein Eintrag", () => {
    expect(pruefeStimmzettel({ art: "einzeln", je: { a: "ja", b: "enthaltung" } }, einzeln)).toEqual({
      art: "einzeln",
      je: { a: "ja", b: "enthaltung" },
    });
  });
  it("fehlende Person → null", () => {
    expect(pruefeStimmzettel({ art: "einzeln", je: { a: "ja" } }, einzeln)).toBeNull();
  });
  it("unbekannte Person → null", () => {
    expect(pruefeStimmzettel({ art: "einzeln", je: { a: "ja", b: "nein", x: "ja" } }, einzeln)).toBeNull();
  });
  it("ungültiger Wert → null", () => {
    expect(pruefeStimmzettel({ art: "einzeln", je: { a: "ja", b: "vielleicht" } }, einzeln)).toBeNull();
    expect(pruefeStimmzettel({ art: "einzeln", je: [] }, einzeln)).toBeNull();
  });
});
