import { describe, expect, it } from "vitest";
import { legeHallenlinkAn, listeHallenlinks, oeffneHallenlink, setzeHallenlinkAnzeige, widerrufeHallenlink } from "./hallenlink";
import { testDb } from "./testDb";

describe("Hallenlinks", () => {
  it("der Schlüssel öffnet die Tafel, bis der Link widerrufen ist, und jeder Abruf wird vermerkt", () => {
    const db = testDb();
    const { id, schluessel } = legeHallenlinkAn(db, "Bildschirm Halle", "Ruben", new Date("2026-12-01T08:00:00Z"));
    expect(listeHallenlinks(db)).toEqual([{ id, bezeichnung: "Bildschirm Halle", angelegtAm: "2026-12-01T08:00:00.000Z", angelegtVon: "Ruben", zuletztGesehenAm: null, anzeige: ["termine"] }]);

    expect(oeffneHallenlink(db, schluessel, new Date("2026-12-02T09:30:00Z"))).toEqual({ anzeige: ["termine"] });
    expect(listeHallenlinks(db)[0]!.zuletztGesehenAm).toBe("2026-12-02T09:30:00.000Z");

    expect(widerrufeHallenlink(db, id)).toBe(true);
    expect(oeffneHallenlink(db, schluessel)).toBeNull();
  });

  it("nur der Hash steht in der Datenbank, und fremde oder kaputte Schlüssel öffnen nichts", () => {
    const db = testDb();
    const { schluessel } = legeHallenlinkAn(db, "Halle", "Ruben");
    expect(JSON.stringify(db.$client.prepare("SELECT * FROM hallenlink").all())).not.toContain(schluessel);
    for (const falsch of [undefined, "", ["x"], "a".repeat(43), schluessel.slice(1), `${schluessel}x`]) {
      expect(oeffneHallenlink(db, falsch)).toBeNull();
    }
  });

  it("was der Bildschirm zeigt, steht am Link; Links von vorher und Unlesbares haben keine Einstellung (IDA-502)", () => {
    const db = testDb();
    const { id, schluessel } = legeHallenlinkAn(db, "Halle", "Ruben");
    expect(setzeHallenlinkAnzeige(db, id, ["plan-a", "termine"])).toBe(true);
    expect(oeffneHallenlink(db, schluessel)).toEqual({ anzeige: ["plan-a", "termine"] });
    expect(setzeHallenlinkAnzeige(db, "fehlt", ["termine"])).toBe(false);
    for (const roh of [null, "[]", '{"x":1}']) {
      db.$client.prepare("UPDATE hallenlink SET anzeige = ?").run(roh);
      expect(oeffneHallenlink(db, schluessel)).toEqual({ anzeige: null });
    }
  });
});
