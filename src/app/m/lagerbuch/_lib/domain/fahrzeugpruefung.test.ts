import { describe, expect, it } from "vitest";
import { istErsteHilfeKasten, kmAkteText, kmText, punktErgebnisText, punktTitel, stufeText } from "./fahrzeugpruefung";

/**
 * IDA-449/IDA-490 — der frühere Schritt „Fahrzeug". Geblieben ist, was gespeicherte Checks lesbar hält,
 * und die Erkennung des Erste-Hilfe-Kastens.
 */
describe("Erste-Hilfe-Kasten und Texte", () => {
  it("erkennt den Erste-Hilfe-Kasten am Namen", () => {
    for (const n of ["Erste-Hilfe-Kasten", "KFZ-Verbandkasten", "Verbandskasten DIN 13164", "erste hilfe Tasche"]) {
      expect(istErsteHilfeKasten(n)).toBe(true);
    }
    for (const n of ["AED", "Verbandmaterial", "Absaugpumpe"]) expect(istErsteHilfeKasten(n)).toBe(false);
  });

  it("Texte", () => {
    expect(kmText(84210)).toBe("84.210 km");
    expect(punktTitel("oel")).toBe("Öl");
    expect(punktTitel("adblue")).toBe("adblue");
    expect(stufeText("viertel")).toBe("¼ oder weniger");
  });
});

describe("Anzeige auf der Check-Detailseite (IDA-449)", () => {
  it("nennt je Punkt, was war", () => {
    expect(punktErgebnisText({ punkt: "oel", antwort: "ok" })).toBe("in Ordnung");
    expect(punktErgebnisText({ punkt: "reifen", antwort: "nachgefuellt" })).toBe("Luft aufgefüllt");
    expect(punktErgebnisText({ punkt: "licht", antwort: "mangel", bemerkung: "Blinker hinten links" }))
      .toBe("Mangel: Blinker hinten links");
    expect(punktErgebnisText({ punkt: "kraftstoff", antwort: "ok", stufe: "halb" })).toBe("Tank ½");
    expect(punktErgebnisText({ punkt: "kraftstoff", antwort: "mangel", stufe: "viertel" })).toBe("Tank ¼ oder weniger (Mangel)");
    expect(punktErgebnisText({ punkt: "kraftstoff", antwort: "nachgefuellt", stufe: "getankt" })).toBe("getankt");
  });

  it("sagt, wohin der Kilometerstand ging", () => {
    expect(kmAkteText(undefined, undefined)).toBeNull();
    expect(kmAkteText(84_210, "uebernommen")).toBe("84.210 km, in die Fahrzeugakte übernommen");
    expect(kmAkteText(8_421, "niedriger")).toBe("8.421 km, niedriger als in der Fahrzeugakte, dort nicht übernommen");
  });
});
