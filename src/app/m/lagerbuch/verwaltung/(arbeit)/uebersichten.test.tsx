// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { clickElement, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { lagerorte } from "../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { karteTrifft, Uebersicht } from "../../_ui/fachblatt/Uebersicht";
import type { Karte } from "../../_lib/lesepfade/karten";
import * as fahrzeugeSeite from "./fahrzeuge/page";
import * as taschenSeite from "./taschen/page";
import * as vorlagenSeite from "./vorlagen/page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const KARTE: Karte = {
  id: "r1", name: "RTW 1", href: "/verwaltung/fahrzeuge/r1", aktiv: true, umriss: "lang", faecher: [],
  zeilen: [{ text: "2 unter Soll", rot: true }, { text: "noch nie geprüft", rot: false }], suche: "UE-1 Fahrzeug 2 unter Soll", rang: 1,
};
const namen = () => queryAll("[data-rolle='karte'] strong").map((n) => n.textContent);

let t: TestDb;
const echt = window.getComputedStyle.bind(window);
beforeAll(() => {
  vi.spyOn(window, "getComputedStyle").mockImplementation((e) => echt(e));
  t = migrierteTestDb("lagerbuch-uebersichten-");
  t.db.insert(lagerorte).values([
    { id: "r1", name: "RTW 1", typ: "fahrzeug" as const, aktiv: true, einheitenart: "fahrzeug" as const },
    { id: "s1", name: "San-Tasche", typ: "fahrzeug" as const, aktiv: true, einheitenart: "tasche" as const },
  ]).run();
});
afterAll(() => { t.schliessen(); vi.restoreAllMocks(); });
afterEach(async () => { await unmount(); });

describe("Übersicht", () => {
  it("führt je Karte auf das Blatt; rot ist nur, wo etwas fehlt", async () => {
    await mount(<Uebersicht karten={[KARTE]} suchen="Suchen" nichts="Noch kein Fahrzeug" ausser="Außer Dienst" />);
    expect(query("[data-rolle='karte']").getAttribute("href")).toBe("/verwaltung/fahrzeuge/r1");
    expect(queryAll("[data-rolle='karte'] span[class]").map((e) => e.textContent)).toEqual(["2 unter Soll"]);
  });

  it("sucht über Name, Kennung und was zu tun ist, jedes Wort für sich", async () => {
    expect(karteTrifft(KARTE, "rtw soll")).toBe(true);
    expect(karteTrifft(KARTE, "ue-1")).toBe(true);
    expect(karteTrifft(KARTE, "rtw abgelaufen")).toBe(false);

    await mount(<Uebersicht karten={[KARTE, { ...KARTE, id: "k", name: "KTW 1", suche: "" }]} suchen="Suchen" nichts="-" ausser="-" />);
    await fill("input[type='search']", "ktw");
    expect(namen()).toEqual(["KTW 1"]);
    await fill("input[type='search']", "gibt es nicht");
    expect(namen()).toEqual([]);
    expect(document.body.textContent).toContain("Nichts gefunden");
  });

  it("stellt Stillgelegtes unter eine eigene Überschrift", async () => {
    await mount(<Uebersicht karten={[{ ...KARTE, id: "a", name: "Alt", aktiv: false }, KARTE]} suchen="Suchen" nichts="-" ausser="Außer Dienst" />);
    expect(namen()).toEqual(["RTW 1", "Alt"]);
    expect(query("h2").textContent).toBe("Außer Dienst");
  });
});

describe("die drei Seiten", () => {
  it("Fahrzeuge und Taschen zeigen je ihre Einheiten und legen ihre Art an", async () => {
    await mount(<>{fahrzeugeSeite.einheitenInhalt(t.db, "fahrzeug", new Date())}</>);
    expect(namen()).toEqual(["RTW 1"]);
    expect(queryAll("button, a").map((b) => b.textContent)).toEqual(expect.arrayContaining(["Neues Fahrzeug", "Check durchführen"]));
    await unmount();
    await mount(<>{fahrzeugeSeite.einheitenInhalt(t.db, "tasche", new Date())}</>);
    expect(namen()).toEqual(["San-Tasche"]);
    expect(queryAll("button").map((b) => b.textContent)).toContain("Neue Tasche");
  });

  it("was alle betrifft, steht im Menü", async () => {
    await mount(<>{fahrzeugeSeite.einheitenInhalt(t.db, "fahrzeug", new Date())}</>);
    await clickElement(query("button[aria-label='Weitere Aktionen']"));
    expect(Array.from(document.body.querySelectorAll("[role='menuitem']")).map((e) => e.textContent)).toEqual([
      "Checklisten drucken", "Zählzettel abtippen", "Fachpläne", "Mit Fahrzeugverwaltung abgleichen",
    ]);
  });

  it("ohne Vorlage steht das da, und anlegen geht", async () => {
    await mount(<>{vorlagenSeite.vorlagenInhalt(t.db)}</>);
    expect(document.body.textContent).toContain("Noch keine Vorlage");
    expect(queryAll("button").map((b) => b.textContent)).toContain("Neue Vorlage");
  });

  it("sind dynamisch und bleiben Server Components", () => {
    for (const s of [fahrzeugeSeite, taschenSeite, vorlagenSeite]) expect(s.dynamic).toBe("force-dynamic");
    for (const s of ["fahrzeuge", "taschen", "vorlagen"]) {
      expect(readFileSync(`src/app/m/lagerbuch/verwaltung/(arbeit)/${s}/page.tsx`, "utf8")).not.toMatch(/^\s*["']use client["']/m);
    }
  });
});
