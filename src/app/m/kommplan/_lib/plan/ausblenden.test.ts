import { describe, expect, it } from "vitest";
import { blendeAus, leseAuswahl } from "./ausblenden";
import type { PlanInhalt } from "./schema";

const st = (id: string, eltern: string | null, lage: "unter" | "links" | "rechts" = "unter") =>
  ({ id, eltern, lage, reihenfolge: 0, zeichen: "x", titel: id, leiter: null, hervorheben: false, verbindungId: null, kanaele: [], kontakte: [], einheiten: [] });
const inhalt = {
  stellen: [st("w", null), st("a", "w"), st("a1", "a"), st("as", "a", "links"), st("b", "w")],
  verbindungen: [], optionen: { leerzeilen: false, vermerkVsNfD: false, qrAufDruck: false, schwarzweiss: false },
} as unknown as PlanInhalt;

describe("blendeAus", () => {
  it("entfernt die Stelle samt Unterbaum und Seitenstellen, ohne den Plan zu ändern", () => {
    const aus = blendeAus(inhalt, ["a"]);
    expect(aus.stellen.map((s) => s.id)).toEqual(["w", "b"]);
    expect(inhalt.stellen).toHaveLength(5);
  });
  it("ohne Auswahl gibt es denselben Inhalt zurück", () => {
    expect(blendeAus(inhalt, [])).toBe(inhalt);
  });
  it("ignoriert eine Auswahl, die alles entfernte", () => {
    expect(blendeAus(inhalt, ["w"])).toBe(inhalt);
  });
});

describe("leseAuswahl", () => {
  it("nimmt mehrfache und kommagetrennte Werte, ohne Unbekannte und Doppelte", () => {
    expect(leseAuswahl(["a,b", "a", "nix"], inhalt)).toEqual(["a", "b"]);
    expect(leseAuswahl(undefined, inhalt)).toEqual([]);
  });
});
