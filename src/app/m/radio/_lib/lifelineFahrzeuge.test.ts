import { describe, expect, it } from "vitest";
import type { BereitgestelltesFahrzeug } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { LIFELINE_HERKUNFT, lifelineBlatt, lifelineZeilen, type LifelineGeraet } from "./lifelineFahrzeuge";

function fz(id: string, teil: Partial<BereitgestelltesFahrzeug> = {}): BereitgestelltesFahrzeug {
  return {
    id, art: "fahrzeug", typ: "RTW", funkrufname: `Rotkreuz ${id}`, funkkenner: null,
    kennzeichen: null, standort: "Wache", aktiv: true, ...teil,
  };
}

function gr(fahrzeugId: string | null, issi: string, teil: Partial<LifelineGeraet> = {}): LifelineGeraet {
  return { fahrzeugId, issi, opta: `OPTA-${issi}`, deviceType: "Fahrzeugfunk", funktion: null, ...teil };
}

describe("lifelineZeilen", () => {
  it("nimmt nur aktive Fahrzeuge, keine Anhänger", () => {
    const zeilen = lifelineZeilen(
      [fz("a"), fz("b", { aktiv: false }), fz("c", { art: "anhaenger" })],
      [],
    );
    expect(zeilen.map((z) => z.kennung)).toEqual(["a"]);
  });

  it("trägt OPTA und ISSI des einen Fahrzeugfunkgeräts", () => {
    const [z] = lifelineZeilen([fz("a")], [gr("a", " 1234501 "), gr("a", "999", { deviceType: "Handfunk" })]);
    expect(z).toMatchObject({ issi: "1234501", opta: "OPTA- 1234501" });
  });

  it("erkennt das Fahrzeugfunkgerät auch an der Funktion „MRT“", () => {
    const [z] = lifelineZeilen([fz("a")], [gr("a", "1", { deviceType: null, funktion: "MRT" })]);
    expect(z?.issi).toBe("1");
  });

  it("lässt OPTA und ISSI leer bei keinem oder mehreren Fahrzeugfunkgeräten", () => {
    const zeilen = lifelineZeilen([fz("a"), fz("b")], [gr("b", "1"), gr("b", "2"), gr("a", "3", { deviceType: "Handfunk" })]);
    expect(zeilen.map((z) => [z.issi, z.opta])).toEqual([[null, null], [null, null]]);
  });

  it("baut das Blatt „Fahrzeuge“ mit den Köpfen des Vertrags und der Herkunft je Zeile", () => {
    const b = lifelineBlatt(lifelineZeilen([fz("a", { kennzeichen: "UE-RK 1" })], [gr("a", "1")]));
    expect(b.name).toBe("Fahrzeuge");
    expect(b.daten[0]?.map((c) => c?.value)).toEqual(
      ["kennung", "herkunft", "funkrufname", "kennzeichen", "opta", "issi", "typ", "standort"],
    );
    expect(b.daten[1]?.map((c) => c?.value ?? null)).toEqual(
      ["a", LIFELINE_HERKUNFT, "Rotkreuz a", "UE-RK 1", "OPTA-1", "1", "RTW", "Wache"],
    );
  });
});
