import { describe, expect, it } from "vitest";
import { befehle } from "./befehle";
import { bereichVon, menuepunkte, menueTitel, seitenDesBereichs } from "./navBereiche";
import type { SuiteNavItem } from "./types";

const NAV: SuiteNavItem[] = [
  { key: "heute", title: "Heute", href: "/v" },
  { key: "artikel", title: "Artikel", menueTitel: "Lager", href: "/v/artikel" },
  { key: "verfall", title: "Verfall", href: "/v/verfall", unter: "artikel", stichworte: ["MHD"] },
];

describe("navBereiche", () => {
  it("zeigt im Menü nur die Bereiche, mit ihrem eigenen Namen", () => {
    expect(menuepunkte(NAV).map(menueTitel)).toEqual(["Heute", "Lager"]);
  });

  it("ordnet eine Seite ihrem Bereich zu und den Bereich sich selbst", () => {
    expect(bereichVon(NAV, "verfall")).toBe("artikel");
    expect(bereichVon(NAV, "artikel")).toBe("artikel");
    expect(seitenDesBereichs(NAV, "artikel").map((e) => e.key)).toEqual(["artikel", "verfall"]);
  });

  it("lässt ein Menü ohne Bereiche unverändert", () => {
    const flach = NAV.map((e) => ({ ...e, unter: undefined }));
    expect(menuepunkte(flach)).toEqual(flach);
  });

  it("die Suche findet weiter jede Seite, nennt ihren Bereich und findet den Bereichsnamen", () => {
    const suche = (eingabe: string) => befehle({ eingabe, nav: NAV, eintraege: [], suchHref: null })
      .map((b) => [b.titel, b.hinweis]);
    expect(suche("mhd")).toEqual([["Verfall", "Lager"]]);
    expect(suche("lager")).toEqual([["Artikel", "Lager"], ["Verfall", "Lager"]]);
  });
});
