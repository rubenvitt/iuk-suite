import { describe, expect, it } from "vitest";
import {
  auffaellig,
  dringlichkeit,
  laeuftAb,
  trifftStatus,
  unterSoll,
  zaehleStatus,
  type BestandStatusZeile,
} from "./bestandStatus";
import { blattAdresse, reiterAus, statusAus } from "./reiter";

/**
 * IDA-232 — die Reiter des Einheitenblatts und die Statuslogik der
 * Bestandsliste.
 */

const ZEILE: BestandStatusZeile = { statusTon: "ok", abgelaufen: false, bestand: 3, soll: 3 };

describe("Statuslogik der Bestandsliste", () => {
  /**
   * ⚠️ DIESELBE TEILUNG WIE DIE KACHELN (DRK-340): eine rote, noch nicht
   * abgelaufene Meldung ist „läuft ab", nicht „abgelaufen". Sonst filterte die
   * Kachel „läuft ab" genau die Zeile weg, die sie gezählt hat.
   */
  it("teilt abgelaufen und läuft ab über die Quelle, nicht über den Ton", () => {
    const rotNichtAbgelaufen = { ...ZEILE, statusTon: "rot" as const };
    expect(laeuftAb(rotNichtAbgelaufen)).toBe(true);
    expect(trifftStatus(rotNichtAbgelaufen, "abgelaufen")).toBe(false);

    const abgelaufen = { ...ZEILE, statusTon: "rot" as const, abgelaufen: true };
    expect(laeuftAb(abgelaufen)).toBe(false);
    expect(trifftStatus(abgelaufen, "abgelaufen")).toBe(true);
    expect(laeuftAb({ ...ZEILE, statusTon: "gelb" })).toBe(true);
  });

  it("rechnet „unter Soll“ gegen die Summe und fasst das Auffällige zusammen", () => {
    expect(unterSoll({ ...ZEILE, bestand: 2 })).toBe(true);
    expect(unterSoll({ ...ZEILE, bestand: 4 })).toBe(false);
    expect(auffaellig(ZEILE)).toBe(false);
    // „nicht erfasst" ist keine Entwarnung, aber auch kein Befund.
    expect(auffaellig({ ...ZEILE, statusTon: null })).toBe(false);
    expect(trifftStatus({ ...ZEILE, statusTon: null }, "nicht-erfasst")).toBe(true);
    expect(trifftStatus(ZEILE, null)).toBe(true);
  });

  it("ordnet abgelaufen vor läuft ab vor unter Soll vor nicht erfasst vor dem Rest", () => {
    const zeilen = [
      ZEILE,
      { ...ZEILE, statusTon: null },
      { ...ZEILE, bestand: 0 },
      { ...ZEILE, statusTon: "gelb" as const },
      { ...ZEILE, statusTon: "rot" as const, abgelaufen: true },
    ];
    expect(zeilen.map(dringlichkeit)).toEqual([4, 3, 2, 1, 0]);
    expect(zaehleStatus(zeilen)).toEqual({
      auffaellig: 3,
      abgelaufen: 1,
      "laeuft-ab": 1,
      "unter-soll": 1,
      "nicht-erfasst": 1,
    });
  });
});

describe("Adressen der Reiter", () => {
  it("lässt den Startreiter aus der Adresse und nennt die anderen", () => {
    expect(blattAdresse("fz 1", "faecher")).toBe("/verwaltung/fahrzeuge/fz%201");
    expect(blattAdresse("fz-1", "einstellungen")).toBe("/verwaltung/fahrzeuge/fz-1?reiter=einstellungen");
    expect(blattAdresse("fz-1", "liste", "abgelaufen"))
      .toBe("/verwaltung/fahrzeuge/fz-1?reiter=liste&status=abgelaufen");
  });

  it("führt alte Links weiter und fällt bei unbekannten Werten auf die Fächer zurück", () => {
    expect(reiterAus("einstellungen")).toBe("einstellungen");
    // Bis IDA-538 hieß die Liste „bestand"; die drei anderen Reiter stehen heute in den Fächern.
    expect(reiterAus("bestand")).toBe("liste");
    for (const alt of ["soll", "plomben", "sauerstoff", "gibt-es-nicht", null]) expect(reiterAus(alt)).toBe("faecher");
    expect(statusAus("laeuft-ab")).toBe("laeuft-ab");
    expect(statusAus("rot")).toBeNull();
  });
});
