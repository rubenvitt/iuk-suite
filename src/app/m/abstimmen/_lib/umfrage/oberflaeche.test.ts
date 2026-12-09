import { describe, expect, it } from "vitest";
import { antwortenText, auswertungText } from "./oberflaeche";

describe("Beschriftung der Auswertung", () => {
  it("Einzahl und Mehrzahl", () => {
    expect(antwortenText(1)).toBe("1 Antwort");
    expect(antwortenText(0)).toBe("0 Antworten");
    expect(auswertungText(1)).toBe("Auswertung (1 Antwort)");
    expect(auswertungText(12)).toBe("Auswertung (12 Antworten)");
  });
  it("ohne Antworten ohne Zahl", () => {
    expect(auswertungText(0)).toBe("Auswertung");
  });
});
