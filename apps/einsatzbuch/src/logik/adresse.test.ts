import { describe, expect, it } from "vitest";

import { fuegeOrt, ortZurStrasse, plzEingabe, startPlz, strassenNamen, teileOrt } from "./adresse";

const ADRESSEN = {
  plz: "29525",
  orte: ["Oldenstadt", "Uelzen"],
  strassen: [
    { name: "Am Bahnhof", ort: "Uelzen" },
    { name: "Bahnhofstraße", ort: "Uelzen" },
    { name: "Bahnhofstraße", ort: "Oldenstadt" },
    { name: "Bahnhofstraße Nord", ort: "Oldenstadt" },
  ],
};

describe("Ort mit PLZ", () => {
  it("teilt und fügt zusammen", () => {
    expect(teileOrt("29525 Uelzen")).toEqual({ plz: "29525", name: "Uelzen" });
    expect(teileOrt("29525")).toEqual({ plz: "29525", name: "" });
    expect(teileOrt("Uelzen")).toEqual({ plz: null, name: "Uelzen" });
    expect(teileOrt("")).toEqual({ plz: null, name: "" });
    expect(fuegeOrt("29525", "Uelzen")).toBe("29525 Uelzen");
    expect(fuegeOrt("295", "Uelzen")).toBe("Uelzen");
    expect(fuegeOrt("29525", "  ")).toBe("");
  });

  it("startet bei leerem Ort mit 29525, sonst mit der PLZ aus dem Ort", () => {
    expect(startPlz("")).toBe("29525");
    expect(startPlz("29559 Wrestedt")).toBe("29559");
    expect(startPlz("Uelzen")).toBe("");
  });

  it("nimmt in die PLZ nur fünf Ziffern", () => {
    expect(plzEingabe("29 525x9")).toBe("29525");
  });
});

describe("Straßen", () => {
  it("bietet jeden Namen einmal an", () => {
    expect(strassenNamen(ADRESSEN)).toEqual(["Am Bahnhof", "Bahnhofstraße", "Bahnhofstraße Nord"]);
    expect(strassenNamen(null)).toEqual([]);
  });

  it("findet den Ort zur Straße samt Hausnummer, die längste passende zuerst", () => {
    expect(ortZurStrasse("Bahnhofstraße 12", ADRESSEN)).toBe("Uelzen");
    expect(ortZurStrasse("bahnhofstraße nord 3", ADRESSEN)).toBe("Oldenstadt");
    expect(ortZurStrasse("Am Bahnhof", ADRESSEN)).toBe("Uelzen");
    expect(ortZurStrasse("Bahnhofstraßenweg 1", ADRESSEN)).toBeNull();
    expect(ortZurStrasse("Bahnhofstraße 1", null)).toBeNull();
  });
});
