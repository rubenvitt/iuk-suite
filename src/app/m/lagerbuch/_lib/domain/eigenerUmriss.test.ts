import { describe, expect, it } from "vitest";
import {
  eigenerUmriss, flaecheVon, HOECHSTENS_TEILE, istEigen, istGueltigerEigener, teileVon, teileZumZeichnen, UMRISSE, umrissLabel, type EigenerUmriss,
} from "./grundriss";
import { skizzeFuer } from "./skizze";
import { standort } from "./taschen";

const KASTEN = { x: 3, y: 2, breite: 19, hoehe: 10 };

describe("Eigener Umriss (IDA-545)", () => {
  it("kommt unverändert zurück und klemmt auf das Raster", () => {
    const teile = [KASTEN, { x: 23, y: 4, breite: 6, hoehe: 6 }];
    expect(eigenerUmriss(teile)).toBe("eigen:3,2,19,10;23,4,6,6");
    expect(teileVon(eigenerUmriss(teile))).toEqual(teile);
    expect(eigenerUmriss([{ x: 28, y: -3, breite: 6, hoehe: 99 }])).toBe("eigen:24,0,6,16");
  });

  it("nimmt nur die eigene Schreibweise an, und Unlesbares zeichnet nichts", () => {
    const zuViele = `eigen:${Array(HOECHSTENS_TEILE + 1).fill("1,1,2,2").join(";")}`;
    for (const w of ["eigen:", "eigen:1,2,3", "eigen:a,b,c,d", "eigen:1,1,2,2;", "eigen:-1,1,2,2", "eigen: 1,1,2,2", "eigen:1,1,1.5,2", "eigen:1,1,99,2", zuViele, "rund", null, 3]) {
      expect(istGueltigerEigener(w), String(w)).toBe(false);
    }
    expect(istGueltigerEigener("eigen:1,1,2,2")).toBe(true);
    for (const w of ["eigen:", "eigen:a,b,c,d", zuViele] as EigenerUmriss[]) {
      expect(flaecheVon(w)).toBeNull();
      expect(skizzeFuer([{ name: "A", seite: "innen", reihenfolge: 1, kasten: KASTEN }], w, new Set(["A"])).kaesten).toHaveLength(1);
    }
  });

  it("umschließt alle Teile und ordnet eine Tasche darin ein", () => {
    const u = eigenerUmriss([KASTEN, { x: 23, y: 4, breite: 6, hoehe: 6 }]);
    expect(flaecheVon(u)).toEqual({ x: 25, y: 15, breite: 270, hoehe: 110 });
    expect(standort({ x: 4, y: 6, breite: 3, hoehe: 2 }, u)).toBe("innen hinten");
  });

  it("fängt mit dem bisherigen Umriss an, jeder ist nachgebaut und speicherbar", () => {
    for (const u of UMRISSE) {
      expect(istGueltigerEigener(eigenerUmriss(teileZumZeichnen(u))), u).toBe(true);
      expect(istEigen(u)).toBe(false);
    }
    expect(teileZumZeichnen("eigen:1,1,2,2")).toEqual([{ x: 1, y: 1, breite: 2, hoehe: 2 }]);
    expect(teileZumZeichnen("eigen:kaputt")).toHaveLength(1);
    expect(umrissLabel("eigen:1,1,2,2")).toBe("Eigener Umriss");
  });
});
