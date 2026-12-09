import { describe, expect, it } from "vitest";
import { artHinweis, codeLink, fingerabdruck, fristAlsFeld, fristAusFeld, mische, schluesselAusText, schluesselDatei, schluesselDateiname } from "./oberflaeche";

describe("Auszählschlüssel als Datei", () => {
  it("Dateiname aus dem Titel, ohne Umlaute und Sonderzeichen, mit Fingerabdruck", () => {
    expect(schluesselDateiname("Wahl der Jugendsprecher:in 2027", "K3_X9Q")).toBe("auszaehlschluessel-wahl-der-jugendsprecher-in-2027-K3_X9Q.txt");
    expect(schluesselDateiname("Größe ä ö ü", "ABCDEF")).toBe("auszaehlschluessel-groesse-ae-oe-ue-ABCDEF.txt");
    expect(schluesselDateiname("!!!", "ABCDEF")).toBe("auszaehlschluessel-wahl-ABCDEF.txt");
  });

  it("Fingerabdruck: die letzten 6 Zeichen des öffentlichen Schlüssels, groß", () => {
    expect(fingerabdruck("BHx-ab_k3x9q")).toBe("_K3X9Q");
    expect(fingerabdruck("BHxyzabcdef")).toBe("ABCDEF");
  });

  it("der Schlüssel kommt aus der eigenen Datei wieder heraus", () => {
    const privat = "ABST1.MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg_-x";
    expect(schluesselAusText(schluesselDatei("Wahl", privat, "ABCDEF"))).toBe(privat);
    expect(schluesselDatei("Wahl", privat, "ABCDEF")).toContain("Fingerabdruck: ABCDEF");
    expect(schluesselAusText(`  ${privat}  `)).toBe(privat);
    expect(schluesselAusText("kein Schlüssel")).toBeNull();
  });
});

describe("Frist im Feld", () => {
  it("Rundlauf über die Wanduhr der Suite-Zone", () => {
    const ms = fristAusFeld("2027-03-28T02:30");
    expect(typeof ms).toBe("number");
    expect(fristAusFeld("2027-01-15T18:00")).toBe(Date.UTC(2027, 0, 15, 17, 0));
    expect(fristAlsFeld(Date.UTC(2027, 0, 15, 17, 0))).toBe("2027-01-15T18:00");
    expect(fristAusFeld("")).toBeNull();
    expect(fristAusFeld("morgen")).toBeUndefined();
    expect(fristAlsFeld(null)).toBe("");
  });
});

describe("Kleinigkeiten", () => {
  it("Code-Link: der Code steht im Fragment, nie in Pfad oder Query", () => {
    expect(codeLink("https://abstimmen.example", "K7QM-3XRP-9TDF")).toBe("https://abstimmen.example/w#K7QM-3XRP-9TDF");
  });
  it("Hinweis zur Art folgt aus Kandidierenden und Plätzen", () => {
    expect(artHinweis(1, 1)).toContain("Ja, Nein oder Enthaltung");
    expect(artHinweis(3, 1)).toContain("einen Namen");
    expect(artHinweis(3, 2)).toContain("bis zu 2 Namen");
  });
  it("mischen behält jeden Eintrag genau einmal", () => {
    const liste = Array.from({ length: 50 }, (_, i) => i);
    expect(mische(liste).sort((a, b) => a - b)).toEqual(liste);
  });
});
