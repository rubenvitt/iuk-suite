import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bereitgestellteFahrzeuge, einsatzbereitschaft, kurzname, technikUebergang, technikUebergangPfad } from "./bereitstellung";
import { stammfahrzeug } from "../_db/schema";
import { loescheFahrzeug, setzeAktiv, speichereFahrzeug } from "./daten";
import { pruefeUebergang } from "./technik/sitzung";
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

describe("IDA-490 — der Übergang in den Technischen Check", () => {
  beforeEach(() => { vi.stubEnv("AUTH_SECRET", "test-geheimnis-bereitstellung"); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("stellt für ein vorhandenes Fahrzeug ein Token aus, das genau dieses Fahrzeug und die Herkunft trägt", async () => {
    const db = testDb();
    const f = speichereFahrzeug(db, null, fahrzeugEingabe.parse(RTW));
    const token = await technikUebergang(f.id, "Lagerbuch: Karte RTW", db);
    expect(token).toEqual(expect.any(String));
    expect(await pruefeUebergang(token!)).toEqual({ stammId: f.id, quelle: "Lagerbuch: Karte RTW", umfang: "check", einheit: null, karte: null, bis: null });
    const nurMelden = await technikUebergang(f.id, "Karte", db, { umfang: "melden", einheit: "rtw", karte: "tk1", bis: 1_798_708_539 });
    expect(await pruefeUebergang(nurMelden!)).toEqual({ stammId: f.id, quelle: "Karte", umfang: "melden", einheit: "rtw", karte: "tk1", bis: 1_798_708_539 });
    expect(technikUebergangPfad("t", "melden")).toBe("/technik/uebergang?u=t&ziel=melden");
    expect(technikUebergangPfad(token!)).toBe(`/technik/uebergang?u=${encodeURIComponent(token!)}`);
  });

  it("kein Token für ein unbekanntes oder gelöschtes Fahrzeug", async () => {
    const db = testDb();
    const f = speichereFahrzeug(db, null, fahrzeugEingabe.parse({ ...RTW, aktiv: false }));
    loescheFahrzeug(db, f.id);
    expect(await technikUebergang(f.id, "Lagerbuch", db)).toBeNull();
    expect(await technikUebergang("gibt-es-nicht", "Lagerbuch", db)).toBeNull();
  });
});

describe("IDA-490 — die Einsatzbereitschaft für die Auswahl im Lagerbuch", () => {
  it("Status und Wort; ein gelöschtes oder unbekanntes Fahrzeug ist null", () => {
    const db = testDb();
    const f = speichereFahrzeug(db, null, fahrzeugEingabe.parse(RTW));
    expect(einsatzbereitschaft(f.id, db)).toEqual({ status: "einsatzbereit", wort: "einsatzbereit", offen: 0 });
    db.update(stammfahrzeug).set({ einsatzStatus: "nicht_einsatzbereit" }).run();
    expect(einsatzbereitschaft(f.id, db)).toEqual({ status: "nicht_einsatzbereit", wort: "nicht einsatzbereit", offen: 0 });
    expect(einsatzbereitschaft("gibt-es-nicht", db)).toBeNull();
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
  // dazu die Werkzeuge für den MCP-Server der Suite (`_mcp/werkzeuge`, IDA-488), den nur `mcp/_lib/module.ts` einsammelt. `_lib/hintergrund` (IDA-523) ruft allein der Boot-Pfad.
  const ERLAUBT = ["@/app/m/fahrzeuge/_lib/bereitstellung", "@/app/m/fahrzeuge/_lib/suiteSuche", "@/app/m/fahrzeuge/_lib/faelligkeiten", "@/app/m/fahrzeuge/_mcp/werkzeuge"];
  it("andere Module importieren aus fahrzeuge nur `_lib/bereitstellung`, `_lib/suiteSuche`, `_lib/faelligkeiten` und `_mcp/werkzeuge`", () => {
    const fremd: string[] = [];
    for (const datei of [...dateien("src/app"), ...dateien("src/core")]) {
      if (datei.startsWith(join("src/app/m/fahrzeuge"))) continue;
      for (const m of readFileSync(datei, "utf8").matchAll(/from\s+["'](@\/app\/m\/fahrzeuge\/[^"']+)["']/g)) {
        if (m[1] === "@/app/m/fahrzeuge/_lib/hintergrund" && datei === join("src/core/bootstrap.ts")) continue;
        if (!ERLAUBT.includes(m[1])) fremd.push(`${datei}: ${m[1]}`);
      }
    }
    expect(fremd).toEqual([]);
  });
});
