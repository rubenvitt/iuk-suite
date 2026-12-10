import { describe, expect, it } from "vitest";
import { hallenlinkGueltig, legeHallenlinkAn, listeHallenlinks, widerrufeHallenlink } from "./hallenlink";
import { testDb } from "./testDb";

describe("Hallenlinks", () => {
  it("der Schlüssel öffnet die Tafel, bis der Link widerrufen ist, und jeder Abruf wird vermerkt", () => {
    const db = testDb();
    const { id, schluessel } = legeHallenlinkAn(db, "Bildschirm Halle", "Ruben", new Date("2026-12-01T08:00:00Z"));
    expect(listeHallenlinks(db)).toEqual([{ id, bezeichnung: "Bildschirm Halle", angelegtAm: "2026-12-01T08:00:00.000Z", angelegtVon: "Ruben", zuletztGesehenAm: null }]);

    expect(hallenlinkGueltig(db, schluessel, new Date("2026-12-02T09:30:00Z"))).toBe(true);
    expect(listeHallenlinks(db)[0]!.zuletztGesehenAm).toBe("2026-12-02T09:30:00.000Z");

    expect(widerrufeHallenlink(db, id)).toBe(true);
    expect(hallenlinkGueltig(db, schluessel)).toBe(false);
  });

  it("nur der Hash steht in der Datenbank, und fremde oder kaputte Schlüssel öffnen nichts", () => {
    const db = testDb();
    const { schluessel } = legeHallenlinkAn(db, "Halle", "Ruben");
    expect(JSON.stringify(db.$client.prepare("SELECT * FROM hallenlink").all())).not.toContain(schluessel);
    for (const falsch of [undefined, "", ["x"], "a".repeat(43), schluessel.slice(1), `${schluessel}x`]) {
      expect(hallenlinkGueltig(db, falsch)).toBe(false);
    }
  });
});
