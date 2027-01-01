import { describe, expect, it } from "vitest";
import { artikelSichtbar } from "./artikelFilter";
import { kategorieSchluessel } from "./kategorie";

describe("artikelSichtbar — je Konto ausgeblendete Kategorien (DRK-294)", () => {
  const ohneHygiene = new Set([kategorieSchluessel("Hygiene")]);

  it("blendet genau die gewählte Kategorie aus", () => {
    expect(artikelSichtbar({ kategorie: "Hygiene" }, ohneHygiene)).toBe(false);
    expect(artikelSichtbar({ kategorie: "Technik" }, ohneHygiene)).toBe(true);
    expect(artikelSichtbar({ kategorie: "Hygiene" }, new Set())).toBe(true);
  });

  it("vergleicht gefaltet: eine andere Schreibweise ist dieselbe Kategorie", () => {
    expect(artikelSichtbar({ kategorie: "HYGIENE" }, ohneHygiene)).toBe(false);
    expect(artikelSichtbar({ kategorie: "Sanitätsmaterial" }, new Set([kategorieSchluessel("SANITÄTSMATERIAL")]))).toBe(false);
  });

  it("lässt einen Artikel ohne Kategorie immer stehen, auch bei leerem Schlüssel", () => {
    expect(artikelSichtbar({ kategorie: null }, ohneHygiene)).toBe(true);
    expect(artikelSichtbar({ kategorie: null }, new Set([""]))).toBe(true);
    expect(artikelSichtbar({ kategorie: "  " }, new Set([""]))).toBe(true);
  });
});
