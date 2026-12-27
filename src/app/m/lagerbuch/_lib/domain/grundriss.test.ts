import { describe, expect, it } from "vitest";
import { GRUNDRISS, kastenAusSpalten, kastenKlemmen, mitKasten, rundgang, vorgabeKaesten } from "./grundriss";

describe("Grundriss der Lagekarte (IDA-484)", () => {
  it("klemmt jeden Kasten aufs Raster, ganzzahlig und mindestens ein Feld groß", () => {
    expect(kastenKlemmen({ x: -3, y: 40, breite: 0, hoehe: 2.6 })).toEqual({ x: 0, y: GRUNDRISS.zeilen - 3, breite: 1, hoehe: 3 });
    expect(kastenKlemmen({ x: 29, y: 0, breite: 5, hoehe: 1 })).toEqual({ x: 25, y: 0, breite: 5, hoehe: 1 });
  });

  it("liest einen Kasten nur, wenn alle vier Spalten gesetzt sind", () => {
    expect(kastenAusSpalten({ x: 1, y: 2, breite: 3, hoehe: null })).toBeNull();
    expect(kastenAusSpalten({ x: 1, y: 2, breite: 3, hoehe: 4 })).toEqual({ x: 1, y: 2, breite: 3, hoehe: 4 });
  });

  it("stellt die bisherige Karte nach: links oben von vorn (rechts), rechts unten, Heck links, tragbar darunter", () => {
    const k = vorgabeKaesten([
      { name: "L1", seite: "links", reihenfolge: 1 },
      { name: "L2", seite: "links", reihenfolge: 2 },
      { name: "R1", seite: "rechts", reihenfolge: 1 },
      { name: "H", seite: "heck", reihenfolge: 1 },
      { name: "I", seite: "innen", reihenfolge: 1 },
      { name: "T", seite: "tragbar", reihenfolge: 1 },
    ]);
    expect(k.get("L1")!.x).toBeGreaterThan(k.get("L2")!.x);
    expect(k.get("L1")!.y).toBeLessThan(k.get("R1")!.y);
    expect(k.get("H")!.x).toBeLessThan(k.get("I")!.x);
    expect(k.get("T")!.y).toBeGreaterThan(k.get("R1")!.y);
    for (const kasten of k.values()) expect(kastenKlemmen(kasten)).toEqual(kasten);
  });

  it("nimmt den gezogenen Kasten vor der Vorgabe", () => {
    const [f] = mitKasten([{ name: "A", seite: "links" as const, reihenfolge: 1, kasten: { x: 1, y: 1, breite: 2, hoehe: 2 } }]);
    expect(f.kasten).toEqual({ x: 1, y: 1, breite: 2, hoehe: 2 });
  });

  it("schlägt als Rundgang links von vorn, Heck, innen, rechts, vorn vor", () => {
    const faecher = mitKasten([
      { name: "vorn", seite: "innen" as const, reihenfolge: 9, kasten: { x: 24, y: 6, breite: 4, hoehe: 4 } },
      { name: "rechts", seite: "rechts" as const, reihenfolge: 1 },
      { name: "innen", seite: "innen" as const, reihenfolge: 1 },
      { name: "heck", seite: "heck" as const, reihenfolge: 1 },
      { name: "links hinten", seite: "links" as const, reihenfolge: 2 },
      { name: "links vorn", seite: "links" as const, reihenfolge: 1 },
    ]);
    expect(rundgang(faecher).map((f) => f.name)).toEqual(["links vorn", "links hinten", "heck", "innen", "rechts", "vorn"]);
  });
});
