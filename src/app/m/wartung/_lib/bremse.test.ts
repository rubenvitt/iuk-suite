import { beforeEach, describe, expect, it, vi } from "vitest";

let b: typeof import("./bremse");
beforeEach(async () => { vi.resetModules(); b = await import("./bremse"); });
const melde = (id: string) => { if (b.meldungGesperrt(id)) return false; b.meldungGebucht(id); return true; };

describe("Notbremse für Meldungen ohne Anmeldung", () => {
  it("deckelt je Gerät, andere Geräte bleiben offen", () => {
    expect(Array.from({ length: 7 }, () => melde("geraet-a"))).toEqual([true, true, true, true, true, false, false]);
    expect(melde("geraet-b")).toBe(true);
  });

  it("ist das Gesamtbudget verbraucht, nimmt jedes andere Gerät noch zwei Meldungen an (IDA-514)", () => {
    for (let g = 0; g < 12; g++) for (let i = 0; i < 5; i++) expect(melde(`flut-${g}`)).toBe(true);
    expect([melde("echt"), melde("echt"), melde("echt")]).toEqual([true, true, false]);
  });
});
