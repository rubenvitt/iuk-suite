import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { alsPrometheusText } from "@/core/metriken";
import { checks, lagerorte, maengel } from "../_db/schema";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { lagerbuchMetriken } from "./metriken";

let t: TestDb;
beforeEach(() => { t = migrierteTestDb(); });
afterEach(() => t.schliessen());

const v2 = (teil: Record<string, unknown> = {}) =>
  JSON.stringify({ version: 2, positionen: [], artikel: [], geraete: [], flaschen: [], verfall: [], art: "kurz", ...teil });

function check(id: string, ergebnis: string, abgeschlossen: Date | null = new Date("2026-12-20T10:00:00Z")) {
  t.db.insert(checks).values({
    id, fahrzeugId: "rtw1", quelleTyp: "token", quelleId: "123-456",
    startedAt: new Date("2026-12-20T09:40:00Z"), completedAt: abgeschlossen, ergebnis,
  }).run();
}

describe("lagerbuchMetriken", () => {
  beforeEach(() => {
    t.db.insert(lagerorte).values({ id: "rtw1", name: "RTW 1", typ: "fahrzeug", einheitenart: "fahrzeug" }).run();
  });

  it("teilt Checks nach Befund und zählt die Befunde", () => {
    check("ok", v2());
    check("geraet", v2({ geraete: [{ geraetId: "g1", vorhanden: false }] }));
    check("fehl", v2({ art: "voll", artikel: [{ artikelId: "a1", sollSumme: 4, istSumme: 1 }] }));
    check("mangel", v2(), new Date("2026-12-22T08:00:00Z"));
    check("offen", v2(), null);
    t.db.insert(maengel).values({
      id: "m1", lagerortId: "rtw1", punkte: ["Licht"], quelleTyp: "token", quelleId: "123-456",
      createdAt: new Date("2026-12-22T08:00:00Z"), checkId: "mangel",
    }).run();

    const text = alsPrometheusText(lagerbuchMetriken(t.db));
    const e = 'einheit="RTW 1",einheitenart="fahrzeug"';
    expect(text).toContain(`lagerbuch_checks_total{art="kurz",${e},ergebnis="ohne_befund"} 1`);
    expect(text).toContain(`lagerbuch_checks_total{art="kurz",${e},ergebnis="mit_befund"} 2`);
    expect(text).toContain(`lagerbuch_checks_total{art="voll",${e},ergebnis="mit_befund"} 1`);
    expect(text).toContain(`lagerbuch_check_befunde_total{befund="geraet",${e}} 1`);
    expect(text).toContain(`lagerbuch_check_befunde_total{befund="fehlbestand",${e}} 3`);
    expect(text).toContain(`lagerbuch_check_befunde_total{befund="mangel",${e}} 1`);
    expect(text).toContain(`lagerbuch_letzter_check_zeitstempel_sekunden{${e}} ${Date.parse("2026-12-22T08:00:00Z") / 1000}`);
    expect(text).toContain('lagerbuch_maengel_offen{ort="RTW 1"} 1');
    expect(text).toContain('lagerbuch_maengel_gemeldet_total{herkunft="check",ort="RTW 1"} 1');
  });

  it("trägt weder Kennungen der Melder noch Freitext", () => {
    check("ok", v2({ kommentar: "Vertraulich" }));
    t.db.insert(maengel).values({
      id: "m2", lagerortId: "rtw1", punkte: ["Licht"], beschreibung: "Vertraulich", melderName: "Jemand",
      quelleTyp: "token", quelleId: "123-456", createdAt: new Date(),
    }).run();
    const text = alsPrometheusText(lagerbuchMetriken(t.db));
    expect(text).not.toMatch(/123-456|Vertraulich|Jemand|Licht/);
  });
});
