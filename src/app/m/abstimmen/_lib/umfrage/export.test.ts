import { describe, expect, it } from "vitest";
import { UNBEKANNTE_OPTION, zelleFuer } from "./export";
import type { Frage } from "./fragen";

const FRAGE: Frage = { id: "f1", art: "mehrfach", titel: "Welche?", pflicht: false, optionen: [{ id: "o-a", text: "A" }] };

describe("zelleFuer", () => {
  it("schreibt nie eine interne Options-Kennung in die Mappe", () => {
    expect(zelleFuer(FRAGE, ["o-a", "o-weg"])).toBe(`A; ${UNBEKANNTE_OPTION}`);
    expect(zelleFuer({ ...FRAGE, art: "einfach" }, "o-weg")).toBe(UNBEKANNTE_OPTION);
  });
});
