import { beforeEach, expect, it } from "vitest";
import { linkMeldungErlaubt, sitzungsMeldungErlaubt } from "./bremse";

beforeEach(() => { delete (globalThis as Record<symbol, unknown>)[Symbol.for("iuk.fahrzeuge.technik.bremse")]; });
const erlaubt = (n: number, f: (i: number) => boolean) => Array.from({ length: n }, (_, i) => f(i)).filter(Boolean).length;

it("die Kartensitzung ist je Fahrzeug, je Karte und insgesamt begrenzt (IDA-508)", () => {
  expect(erlaubt(12, (i) => sitzungsMeldungErlaubt({ stammId: "f", quelle: `k${i}` }))).toBe(10);
  expect(erlaubt(25, (i) => sitzungsMeldungErlaubt({ stammId: `g${i}`, quelle: "karte" }))).toBe(20);
  expect(erlaubt(100, (i) => sitzungsMeldungErlaubt({ stammId: `h${i}`, quelle: `h${i}` }))).toBe(70);
});

it("ein gefluteter Weg sperrt den anderen nicht", () => {
  expect(erlaubt(12, () => sitzungsMeldungErlaubt({ stammId: "f", quelle: "karte" }))).toBe(10);
  expect(erlaubt(6, () => linkMeldungErlaubt("f"))).toBe(5);
});
