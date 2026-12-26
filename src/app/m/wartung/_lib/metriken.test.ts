import { describe, expect, it } from "vitest";
import { alsPrometheusText } from "@/core/metriken";
import { art, eintrag, geraet, gruppe, mangel, pruefart } from "../_db/schema";
import { wartungMetriken } from "./metriken";
import { testDb } from "./testDb";

describe("wartungMetriken", () => {
  it("zählt Geräte nach Zustand, Prüfungen nach Ergebnis und offene Mängel", () => {
    const db = testDb();
    const jetzt = Date.parse("2026-12-20T10:00:00Z");
    db.insert(gruppe).values({ id: "gr", name: "Technik", angelegtAm: jetzt, aktualisiertAm: jetzt } as typeof gruppe.$inferInsert).run();
    db.insert(art).values({ id: "se", name: "Stromerzeuger", einzahl: "Stromerzeuger", angelegtAm: jetzt, aktualisiertAm: jetzt }).run();
    db.insert(pruefart).values({ id: "dguv", name: "Elektroprüfung", wer: "elektrofachkraft", monate: 12 }).run();
    for (const id of ["g1", "g2", "g3"]) {
      db.insert(geraet).values({ id, gruppeId: "gr", artId: "se", name: `Geheim ${id}`, ortArt: "lager", ort: "Halle", angelegtAm: jetzt, aktualisiertAm: jetzt }).run();
    }
    db.insert(mangel).values({ id: "m1", geraetId: "g2", text: "Geheim", einsatzbereit: false, gemeldetAm: jetzt, gemeldetVon: "Jemand" }).run();
    db.insert(mangel).values({ id: "m2", geraetId: "g3", text: "Geheim", einsatzbereit: true, gemeldetAm: jetzt }).run();
    db.insert(eintrag).values({ id: "e1", geraetId: "g1", typ: "pruefung", pruefartId: "dguv", titel: "Elektroprüfung", am: "2026-12-20", ergebnis: "ok", wer: "Jemand", angelegtAm: jetzt }).run();

    const text = alsPrometheusText(wartungMetriken(db));
    expect(text).toContain('wartung_geraete{art="Stromerzeuger",zustand="ok"} 1');
    expect(text).toContain('wartung_geraete{art="Stromerzeuger",zustand="defekt"} 1');
    expect(text).toContain('wartung_geraete{art="Stromerzeuger",zustand="mangel"} 1');
    expect(text).toContain('wartung_pruefungen_total{art="Stromerzeuger",ergebnis="ok",pruefart="Elektroprüfung"} 1');
    expect(text).toContain('wartung_maengel_offen{art="Stromerzeuger",einsatzbereit="nein"} 1');
    expect(text).not.toMatch(/Geheim|Jemand|Halle/);
  });
});
