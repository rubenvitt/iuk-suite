import { expect, it } from "vitest";
import { Gesamtbremse } from "./gesamtbremse";

it("ein leerer Topf lässt jedem seinen Anteil, aber nicht mehr", () => {
  let jetzt = 0;
  const b = new Gesamtbremse({ windowMs: 1000, max: 5, anteil: 2, now: () => jetzt });
  const sende = (key: string, topf = "alle") => { if (b.istGesperrt(topf, key)) return false; b.buche(topf, key); return true; };
  expect(Array.from({ length: 7 }, () => sende("a"))).toEqual([true, true, true, true, true, false, false]);
  expect([sende("b"), sende("b"), sende("b")]).toEqual([true, true, false]);
  expect(sende("a", "anderer Topf")).toBe(true);
  jetzt = 1001;
  expect(sende("a")).toBe(true);
});
