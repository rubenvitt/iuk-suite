import { describe, expect, it } from "vitest";
import { hatPlatz, holWeg, platzRang, platzText, vergleichePlatzRang, type HolPlaetze } from "./lagerplatz";

describe("Lagerplatz (IDA-476)", () => {
  it("bleibt ohne Schrank und Ebene beim alten Wort", () => {
    expect(platzText("Handlager", { schrank: null, ebene: null, fach: "A-01" })).toBe("Handlager-Fach A-01");
    expect(platzText("Handlager", { schrank: null, ebene: null, fach: "" })).toBe("Handlager");
  });

  it("nennt Schrank, Ebene und Fach mit Komma", () => {
    expect(platzText("Handlager", { schrank: "Handlager 1", ebene: 2, fach: "A-01" }))
      .toBe("Handlager 1, Ebene 2, Fach A-01");
    expect(platzText("Handlager", { schrank: null, ebene: 3, fach: null })).toBe("Handlager, Ebene 3");
    expect(platzText("Bund-Lager", { schrank: "Regal 2", ebene: null, fach: " " })).toBe("Regal 2");
  });

  it("erkennt einen leeren Platz", () => {
    expect(hatPlatz(null)).toBe(false);
    expect(hatPlatz({ schrank: null, ebene: null, fach: " " })).toBe(false);
    expect(hatPlatz({ schrank: null, ebene: 1, fach: null })).toBe(true);
  });

  it("ordnet nach Schrank, Ebene, Fach", () => {
    const r = (schrank: number | null, ebene: number | null, fach: string) =>
      platzRang({ schrank: schrank === null ? null : `S${schrank}`, ebene, fach }, schrank);
    const liste = [r(1, 2, "B"), r(0, 3, "A"), r(1, 1, "Z"), r(null, null, "C"), r(1, 2, "A10"), r(1, 2, "A9"), r(null, null, "")];
    expect(liste.sort(vergleichePlatzRang)).toEqual([
      r(null, null, "C"), r(0, 3, "A"), r(1, 1, "Z"), r(1, 2, "A9"), r(1, 2, "A10"), r(1, 2, "B"), r(null, null, ""),
    ]);
  });

  describe("holWeg", () => {
    const basis: HolPlaetze = {
      stammplatz: "Handlager 1, Ebene 2", stammRang: [0, 2, ""],
      nachfuellplatz: "Handlager 3, Ebene 1", nachfuellRang: [2, 1, ""], stammBestand: 5,
    };
    it("holt vom Stammplatz, wenn er reicht", () => {
      expect(holWeg(basis, 5)).toEqual({ erst: "Handlager 1, Ebene 2", erstRang: [0, 2, ""], rest: null });
    });
    it("nennt den Nachfüllplatz für den Rest", () => {
      expect(holWeg(basis, 8).rest).toEqual({ platz: "Handlager 3, Ebene 1", art: "rest" });
    });
    it("geht bei leerem Stammplatz gleich zum Nachfüllplatz", () => {
      expect(holWeg({ ...basis, stammBestand: 0 }, 3)).toEqual({ erst: "Handlager 3, Ebene 1", erstRang: [2, 1, ""], rest: null });
    });
    it("nennt den Nachfüllplatz für den Fall, wenn der Bestand am Stammplatz unbekannt ist", () => {
      expect(holWeg({ ...basis, stammBestand: null }, 3).rest).toEqual({ platz: "Handlager 3, Ebene 1", art: "falls" });
    });
    it("ohne Nachfüllplatz bleibt es beim Stammplatz", () => {
      expect(holWeg({ ...basis, nachfuellplatz: null, nachfuellRang: null, stammBestand: 0 }, 3).rest).toBeNull();
    });
  });
});
