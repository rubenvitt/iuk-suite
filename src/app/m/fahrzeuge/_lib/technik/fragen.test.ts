import { describe, expect, it } from "vitest";
import { beschreibungAus, FRAGEN, FRAGEN_FREI, fragenFuer, lageAus } from "./fragen";
import { KATALOG } from "./katalog";

describe("Fragen je Punkt (IDA-534)", () => {
  it("jeder Punkt des Katalogs hat seine Fragen, keiner zu viel", () => {
    expect(Object.keys(FRAGEN).sort()).toEqual(KATALOG.flatMap((k) => k.punkte.map((p) => p.schluessel)).sort());
  });
  it("„Springt nicht an“ fragt nicht nach der Stelle und braucht keinen Text", () => {
    const f = fragenFuer("start");
    expect(f.wo).toBeUndefined();
    expect(beschreibungAus(f, " ", "unklar")).toBe("Springt nur manchmal an");
    expect(beschreibungAus(f, "Klackt nur", "nicht_einsatzbereit")).toBe("Klackt nur");
    expect(lageAus(f, "einsatzbereit")).toBeNull();
  });
  it("fehlende Scheibenwaschflüssigkeit fragt nicht nach dem Fahren", () => {
    expect(lageAus(fragenFuer("waschwasser"), null)).toBe("einsatzbereit");
  });
  it("ohne eigenen Satz bleibt der Text Pflicht; unbekannte und freie Punkte fragen allgemein", () => {
    expect(beschreibungAus(fragenFuer("lenkung"), "", "unklar")).toBe("");
    expect(fragenFuer(null)).toBe(FRAGEN_FREI);
    expect(fragenFuer("gibtesnicht")).toBe(FRAGEN_FREI);
  });
});
