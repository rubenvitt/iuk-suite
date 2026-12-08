import { describe, expect, it } from "vitest";
import { umfrageSignatur } from "./eingabe";

const STAND = {
  titel: "Rückblick",
  einleitung: "Hallo",
  abschluss: "",
  fragen: [{ id: "f1", art: "kurztext", titel: "Was fehlt?", hilfe: "Ehrlich", pflicht: false }],
  frist: null,
};

describe("umfrageSignatur", () => {
  it("gleich für Stände, die der Server gleich ablegt (Leerraum, Schlüsselreihenfolge, frist undefined/null)", () => {
    const anders = {
      frist: undefined,
      fragen: [{ pflicht: false, titel: "Was fehlt?", id: "f1", art: "kurztext", hilfe: "Ehrlich" }],
      abschluss: " ",
      einleitung: "Hallo ",
      titel: " Rückblick",
    };
    expect(umfrageSignatur(anders)).toBe(umfrageSignatur(STAND));
  });

  it("verschieden bei echtem Unterschied, null für Unannehmbares", () => {
    expect(umfrageSignatur({ ...STAND, einleitung: "Hallo!" })).not.toBe(umfrageSignatur(STAND));
    expect(umfrageSignatur({ ...STAND, titel: " " })).toBeNull();
  });
});
