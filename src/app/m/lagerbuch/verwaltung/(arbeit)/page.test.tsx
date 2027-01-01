// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import {
  artikel, buchungen, chargen, checks, geraete, lagerorte, maengel, o2Flaschen, o2Messungen, sollPositionen,
} from "../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { HANDLAGER_ID } from "../../_lib/konstanten";
import { CHECK_BEFUND_TAGE, heuteDaten, verwaltungInhalt } from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const JETZT = new Date("2026-08-07T12:00:00Z");

let t: TestDb;

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-seite-uebersicht-");
});

afterEach(async () => {
  await unmount();
  t.schliessen();
});

function artikelMit({
  id,
  name,
  bestand,
  mindestbestand,
  verfall,
}: {
  id: string;
  name: string;
  bestand: number;
  mindestbestand: number;
  verfall?: string;
}) {
  t.db.insert(artikel).values({
    id,
    name,
    einheit: "Stk",
    fach: "A1",
    mindestbestand,
    aktiv: true,
    createdAt: new Date("2026-08-07T10:00:00Z"),
  }).run();
  if (!verfall) return;

  const chargeId = `charge-${id}`;
  t.db.insert(chargen).values({
    id: chargeId,
    artikelId: id,
    chargenNr: `LOT-${id}`,
    verfall,
    createdAt: new Date("2020-01-01T10:00:00Z"),
  }).run();
  if (bestand === 0) return;

  t.db.insert(buchungen).values({
    id: `buchung-${id}`,
    ts: new Date("2026-08-07T11:00:00Z"),
    typ: "zugang",
    artikelId: id,
    chargeId,
    lagerortId: HANDLAGER_ID,
    menge: bestand,
    quelleTyp: "system",
    quelleId: "test",
    referenz: null,
    kommentar: null,
  }).run();
}

function importiertUnsichereAntdTableForm(quelle: string): boolean {
  const source = ts.createSourceFile(
    "page.tsx",
    quelle,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  return source.statements.some((statement) => {
    if (
      !ts.isImportDeclaration(statement)
      || !ts.isStringLiteral(statement.moduleSpecifier)
      || statement.moduleSpecifier.text !== "antd"
    ) return false;
    const importClause = statement.importClause;
    if (!importClause) return false;
    if (importClause.name) return true;
    if (importClause.namedBindings && ts.isNamespaceImport(importClause.namedBindings)) {
      return true;
    }
    const bindungen = importClause.namedBindings;
    return bindungen && ts.isNamedImports(bindungen)
      ? bindungen.elements.some(
        (element) => (element.propertyName?.text ?? element.name.text) === "Table",
      )
      : false;
  });
}

describe("Heute", () => {
  const ids = () => queryAll("section[data-rolle^='heute-']").map((s) => s.getAttribute("data-rolle")!.slice("heute-".length));
  const kopf = (id: string) => queryAll(`[data-rolle='heute-${id}'] h2 button`)[0]!;
  const einheit = (id: string, aktiv = true) =>
    t.db.insert(lagerorte).values({ id, name: id.toUpperCase(), typ: "fahrzeug", einheitenart: "fahrzeug", aktiv }).run();

  it("sagt bei leerer Datenbank nur, dass nichts offen ist", async () => {
    await mount(verwaltungInhalt(t.db, JETZT));
    expect(ids()).toEqual([]);
    expect(document.body.textContent).toContain("Nichts offen");
  });

  it("stellt Abgelaufenes zuerst und klappt genau einen Stapel auf", async () => {
    artikelMit({ id: "a-leer", name: "Aluminiumdecke", bestand: 0, mindestbestand: 5 });
    artikelMit({ id: "a-bald", name: "Beatmungsmaske", bestand: 50, mindestbestand: 1, verfall: "2026-08" });
    artikelMit({ id: "a-weg", name: "Zellstoff", bestand: 50, mindestbestand: 1, verfall: "2026-07" });
    artikelMit({ id: "a-gut", name: "Dreiecktuch", bestand: 50, mindestbestand: 1, verfall: "2099-12" });

    await mount(verwaltungInhalt(t.db, JETZT));
    expect(ids()).toEqual(["abgelaufen", "bestellen", "bald"]);
    expect(ids().map((id) => kopf(id).getAttribute("aria-expanded"))).toEqual(["true", "false", "false"]);
    expect(kopf("abgelaufen").textContent).toBe("1abgelaufen");
    expect(queryAll("[data-zeile]").map((z) => z.textContent)).toEqual([expect.stringContaining("Zellstoff")]);

    await clickElement(kopf("bestellen"));
    expect(ids().map((id) => kopf(id).getAttribute("aria-expanded"))).toEqual(["false", "true", "false"]);
    expect(queryAll("[data-zeile]").map((z) => z.textContent)).toEqual([expect.stringContaining("Aluminiumdecke")]);
  });

  it("zählt den Sollbestand je Artikel über alle Fächer und nur auf Einheiten im Dienst", () => {
    artikelMit({ id: "a", name: "Kompressen", bestand: 0, mindestbestand: 0 });
    for (const id of ["rtw-1", "rtw-alt"]) {
      einheit(id, id === "rtw-1");
      t.db.insert(sollPositionen).values([
        { id: `${id}-1`, fahrzeugId: id, fachLabel: "Fach 1", artikelId: "a", soll: 3 },
        { id: `${id}-2`, fahrzeugId: id, fachLabel: "Fach 2", artikelId: "a", soll: 2 },
      ]).run();
    }
    expect(heuteDaten(t.db, JETZT).auffuellen)
      .toEqual([{ id: "rtw-1", name: "RTW-1", neben: "5 Kompressen", href: "/verwaltung/fahrzeuge/rtw-1" }]);
  });

  it("trennt, was jetzt dran ist, von dem, was bald fällig wird", () => {
    einheit("rtw-1");
    const geraet = { lagerortId: "rtw-1", typ: "medizin" as const, createdAt: JETZT, fachLabel: "Fach 1" };
    t.db.insert(geraete).values([
      { ...geraet, id: "g-rot", name: "Absaugpumpe", mtkFaellig: "2026-07-01" },
      { ...geraet, id: "g-gut", name: "AED", mtkFaellig: "2029-07-01" },
      { ...geraet, id: "g-aus", name: "Alt", mtkFaellig: "2026-07-01", aktiv: false },
    ]).run();
    const flasche = { lagerortId: "rtw-1", nennfuelldruckBar: 200, createdAt: JETZT, fachLabel: "Fach 1", verfall: "2030-01" };
    t.db.insert(o2Flaschen).values([{ ...flasche, id: "o-leer", name: "O2 A" }, { ...flasche, id: "o-voll", name: "O2 B" }]).run();
    t.db.insert(o2Messungen).values([
      { id: "m-1", flascheId: "o-leer", ts: JETZT, druckBar: 20, quelleTyp: "system", quelleId: "test" },
      { id: "m-2", flascheId: "o-voll", ts: JETZT, druckBar: 200, quelleTyp: "system", quelleId: "test" },
    ]).run();

    const d = heuteDaten(t.db, JETZT);
    expect(d.geraete.map((z) => z.name)).toEqual(["Absaugpumpe"]);
    expect(d.sauerstoff.map((z) => z.name)).toEqual(["O2 A"]);
    expect(d.baldDinge).toEqual([]);
  });

  it("nennt Geräte ohne Fach bei ihrer Einheit", () => {
    einheit("rtw-1");
    t.db.insert(geraete).values([
      { id: "g-1", name: "Blutdruckmanschette", typ: "objekt", lagerortId: "rtw-1", createdAt: JETZT },
      { id: "g-2", name: "Spineboard", typ: "objekt", lagerortId: "rtw-1", createdAt: JETZT, fachLabel: "Fach 1" },
    ]).run();
    expect(heuteDaten(t.db, JETZT).ohneFach)
      .toEqual([{ id: "rtw-1", name: "RTW-1", neben: "Blutdruckmanschette", href: "/verwaltung/fahrzeuge/rtw-1" }]);
  });

  it("zeigt offene Mängel, erledigte nicht", () => {
    einheit("rtw-1");
    const mangel = { lagerortId: "rtw-1", punkte: ["Licht defekt"], quelleTyp: "token" as const, quelleId: "x", createdAt: JETZT };
    t.db.insert(maengel).values([{ ...mangel, id: "m-offen" }, { ...mangel, id: "m-zu", erledigtAt: JETZT, erledigtVon: "x" }]).run();
    expect(heuteDaten(t.db, JETZT).maengel.map((m) => m.id)).toEqual(["m-offen"]);
  });

  it("zeigt Checks mit Befund vierzehn Tage lang, unauffällige gar nicht", () => {
    einheit("rtw-1");
    const check = (id: string, tageHer: number, intakt: boolean) => {
      const ts = new Date(JETZT.getTime() - tageHer * 86_400_000);
      t.db.insert(checks).values({
        id, fahrzeugId: "rtw-1", quelleTyp: "system", quelleId: "test", startedAt: ts, completedAt: ts,
        ergebnis: JSON.stringify({
          version: 2, positionen: [], artikel: [], geraete: [], flaschen: [], verfall: [], plomben: [{ plombeId: "p", intakt }],
        }),
      }).run();
    };
    check("neu", 1, false);
    check("gut", 1, true);
    check("alt", CHECK_BEFUND_TAGE + 1, false);
    const [zeile, ...rest] = heuteDaten(t.db, JETZT).checks;
    expect(rest).toEqual([]);
    expect(zeile).toMatchObject({ id: "neu", name: "RTW-1", href: "/verwaltung/checks/neu" });
    expect(zeile!.neben).toContain("1 Plombe offen");
  });

  it("erkennt benannte, Alias-, Namespace- und Default-Importe als Negativproben", () => {
    expect(importiertUnsichereAntdTableForm('import { Table } from "antd";')).toBe(true);
    expect(importiertUnsichereAntdTableForm(
      'import { Table as UebersichtsTabelle } from "antd";',
    )).toBe(true);
    expect(importiertUnsichereAntdTableForm('import * as antd from "antd";')).toBe(true);
    expect(importiertUnsichereAntdTableForm('import antd from "antd";')).toBe(true);
    expect(importiertUnsichereAntdTableForm(
      'import { Card as Karte, Empty } from "antd";',
    )).toBe(false);
  });

  it("importiert in der directive-freien RSC-Seite keine antd-Table", () => {
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/page.tsx",
      "utf8",
    );
    expect(importiertUnsichereAntdTableForm(quelle)).toBe(false);
    expect(quelle).not.toMatch(/["']use client["']/);
  });
});
