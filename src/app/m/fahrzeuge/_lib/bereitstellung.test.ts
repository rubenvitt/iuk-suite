import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bereitgestellteFahrzeuge, fahrzeugFuerCheck, kilometerAusCheck, kurzname } from "./bereitstellung";
import { trageKilometerEin } from "./akte/daten";
import { setzeAktiv, speichereFahrzeug } from "./daten";
import { fahrzeugEingabe } from "./eingabe";
import { testDb } from "./testDb";

const RTW = { art: "fahrzeug", typ: "RTW", funkrufname: "Rotkreuz Uelzen 11-83-1", funkkenner: "11-83-1", kennzeichen: "UE-RK 831", standort: "Uelzen", bemerkung: "Wache Nord", aktiv: true };

describe("bereitgestellteFahrzeuge — was das Modul anderen Modulen herausgibt", () => {
  it("genau diese Felder, ohne Bemerkung und Zeitstempel", () => {
    const db = testDb();
    speichereFahrzeug(db, null, fahrzeugEingabe.parse(RTW));
    const b = bereitgestellteFahrzeuge(db);
    expect(b.fahrzeuge).toHaveLength(1);
    expect(Object.keys(b.fahrzeuge[0]).sort()).toEqual(["aktiv", "art", "funkkenner", "funkrufname", "id", "kennzeichen", "standort", "typ"]);
  });

  it("auch deaktivierte, mit Status — der Empfänger deaktiviert sie dann bei sich", () => {
    const db = testDb();
    const f = speichereFahrzeug(db, null, fahrzeugEingabe.parse(RTW));
    setzeAktiv(db, f.id, false);
    expect(bereitgestellteFahrzeuge(db).fahrzeuge.map((x) => x.aktiv)).toEqual([false]);
  });

  it("der Stand rückt mit jeder Änderung vor und ist ohne Bestand null", () => {
    const db = testDb();
    expect(bereitgestellteFahrzeuge(db).stand).toBeNull();
    const f = speichereFahrzeug(db, null, fahrzeugEingabe.parse(RTW), new Date("2026-10-21T08:00:00Z"));
    expect(bereitgestellteFahrzeuge(db).stand).toBe("2026-10-21T08:00:00.000Z");
    setzeAktiv(db, f.id, false, new Date("2026-10-22T08:00:00Z"));
    expect(bereitgestellteFahrzeuge(db).stand).toBe("2026-10-22T08:00:00.000Z");
  });
});

describe("IDA-449 — der Kilometerstand aus dem Lagerbuch-Check", () => {
  it("liest Art und Kilometerstand; ein unbekanntes Fahrzeug ist null", () => {
    const db = testDb();
    const f = speichereFahrzeug(db, null, fahrzeugEingabe.parse(RTW));
    expect(fahrzeugFuerCheck(f.id, db)).toEqual({ art: "fahrzeug", km: null });
    trageKilometerEin(db, f.id, { km: 84_000 }, "2026-12-01");
    expect(fahrzeugFuerCheck(f.id, db)).toEqual({ art: "fahrzeug", km: 84_000 });
    expect(fahrzeugFuerCheck("gibt-es-nicht", db)).toBeNull();
  });

  it("übernimmt nach der Regel der Akte: nie rückwärts, nie beim Anhänger, wirft nicht", () => {
    const db = testDb();
    const f = speichereFahrzeug(db, null, fahrzeugEingabe.parse(RTW));
    expect(kilometerAusCheck(f.id, 84_210, db)).toBe("uebernommen");
    expect(fahrzeugFuerCheck(f.id, db)?.km).toBe(84_210);
    expect(kilometerAusCheck(f.id, 80_000, db)).toBe("niedriger");
    expect(fahrzeugFuerCheck(f.id, db)?.km).toBe(84_210);
    const anh = speichereFahrzeug(db, null, fahrzeugEingabe.parse({ ...RTW, art: "anhaenger", funkkenner: "", kennzeichen: "" }));
    expect(kilometerAusCheck(anh.id, 10, db)).toBe("anhaenger");
    expect(kilometerAusCheck("gibt-es-nicht", 10, db)).toBe("unbekannt");
  });
});

describe("kurzname", () => {
  it("Typ und Funkkenner, ohne Funkkenner der Funkrufname", () => {
    expect(kurzname(RTW)).toBe("RTW 11-83-1");
    expect(kurzname({ ...RTW, funkkenner: null })).toBe("Rotkreuz Uelzen 11-83-1");
  });
});

/*
 * Modul-Interna sind kein API (docs/design/README.md). Aus einem anderen Modul darf ausschließlich
 * diese eine Datei kommen — Quelltext-Scan wie `helfer/_lib/bereitstellung.test.ts`.
 */
describe("Modulgrenze", () => {
  function dateien(ordner: string): string[] {
    return readdirSync(ordner, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? dateien(join(ordner, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(ordner, e.name)] : []);
  }
  // Zwei weitere veröffentlichte Dateien fürs Portal: `_lib/suiteSuche` (suiteweite Suche, IDA-301) und `_lib/faelligkeiten` („Was steht an“, IDA-299);
  // dazu die Werkzeuge für den MCP-Server der Suite (`_mcp/werkzeuge`, IDA-488), den nur `mcp/_lib/module.ts` einsammelt.
  const ERLAUBT = ["@/app/m/fahrzeuge/_lib/bereitstellung", "@/app/m/fahrzeuge/_lib/suiteSuche", "@/app/m/fahrzeuge/_lib/faelligkeiten", "@/app/m/fahrzeuge/_mcp/werkzeuge"];
  it("andere Module importieren aus fahrzeuge nur `_lib/bereitstellung`, `_lib/suiteSuche`, `_lib/faelligkeiten` und `_mcp/werkzeuge`", () => {
    const fremd: string[] = [];
    for (const datei of [...dateien("src/app"), ...dateien("src/core")]) {
      if (datei.startsWith(join("src/app/m/fahrzeuge"))) continue;
      for (const m of readFileSync(datei, "utf8").matchAll(/from\s+["'](@\/app\/m\/fahrzeuge\/[^"']+)["']/g)) {
        if (!ERLAUBT.includes(m[1])) fremd.push(`${datei}: ${m[1]}`);
      }
    }
    expect(fremd).toEqual([]);
  });
});
