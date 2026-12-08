import { describe, expect, it } from "vitest";
import { mischeStabil } from "./mischen";

describe("mischeStabil", () => {
  it("ist von der Eingangsreihenfolge unabhängig", () => {
    const a = ["eins", "zwei", "drei", "vier", "fünf"];
    const b = [...a].reverse();
    expect(mischeStabil(a, (t) => t)).toEqual(mischeStabil(b, (t) => t));
  });
  it("mutiert die Eingabe nicht und behält alle Elemente", () => {
    const a = ["x", "y", "z"];
    const kopie = [...a];
    const out = mischeStabil(a, (t) => t);
    expect(a).toEqual(kopie);
    expect([...out].sort()).toEqual(kopie);
  });
});
