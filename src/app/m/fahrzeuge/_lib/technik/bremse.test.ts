import { beforeEach, expect, it } from "vitest";
import { linkMeldungGebucht, linkMeldungGesperrt, sitzungsMeldungErlaubt } from "./bremse";

beforeEach(() => { delete (globalThis as Record<symbol, unknown>)[Symbol.for("iuk.fahrzeuge.technik.bremse")]; });
const erlaubt = (n: number, f: (i: number) => boolean) => Array.from({ length: n }, (_, i) => f(i)).filter(Boolean).length;
const link = (linkId: string, stammId: string) => { if (linkMeldungGesperrt(linkId, stammId)) return false; linkMeldungGebucht(linkId, stammId); return true; };

it("die Kartensitzung ist je Fahrzeug, je Karte und insgesamt begrenzt (IDA-508)", () => {
  expect(erlaubt(12, (i) => sitzungsMeldungErlaubt({ stammId: "f", quelle: `k${i}` }))).toBe(10);
  expect(erlaubt(25, (i) => sitzungsMeldungErlaubt({ stammId: `g${i}`, quelle: "karte" }))).toBe(20);
  for (let f = 0; f < 7; f++) expect(erlaubt(10, () => sitzungsMeldungErlaubt({ stammId: `h${f}`, quelle: `h${f}` }))).toBe(10);
  // Hundert sind gebucht: jede Karte hat je Fahrzeug noch zwei (IDA-514).
  expect(erlaubt(5, () => sitzungsMeldungErlaubt({ stammId: "neu", quelle: "neu" }))).toBe(2);
});

it("ein gefluteter Weg sperrt den anderen nicht", () => {
  expect(erlaubt(12, () => sitzungsMeldungErlaubt({ stammId: "f", quelle: "karte" }))).toBe(10);
  expect(erlaubt(6, () => link("l", "f"))).toBe(5);
});

it("ein gefluteter Meldelink hat 30 je Stunde und danach zwei je Fahrzeug; andere Links melden weiter (IDA-514)", () => {
  expect(erlaubt(60, (i) => link("a", `f${i % 6}`))).toBe(30);
  expect(erlaubt(5, () => link("a", "f9"))).toBe(2);
  // Dasselbe Fahrzeug über einen anderen Link: volles Kontingent.
  expect(erlaubt(6, () => link("b", "f0"))).toBe(5);
});

it("auch zwei geflutete Links schließen den Weg für einen dritten nicht (IDA-514)", () => {
  for (const l of ["a", "b"]) expect(erlaubt(60, (i) => link(l, `f${i % 6}`))).toBe(30);
  expect(erlaubt(5, () => link("c", "f0"))).toBe(2);
});
