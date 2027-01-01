import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { aktiverEintrag } from "@/core/shell/SuiteNav";
import { menuepunkte, menueTitel } from "@/core/shell/navBereiche";
import { bereichsreiter, LAGERBUCH_NAV, OHNE_REITER } from "./nav";

describe("LAGERBUCH_NAV: fünf Bereiche und Einrichten (IDA-538)", () => {
  it("zeigt im Menü genau sechs Einträge", () => {
    expect(menuepunkte(LAGERBUCH_NAV).map((e) => [menueTitel(e), e.href])).toEqual([
      ["Heute", "/verwaltung"],
      ["Fahrzeuge", "/verwaltung/fahrzeuge"],
      ["Lager", "/verwaltung/artikel"],
      ["Geräte", "/verwaltung/geraete"],
      ["Verlauf", "/verwaltung/journal"],
      ["Einrichten", "/verwaltung/lagerorte"],
    ]);
  });

  it("führt jede Seite von vorher weiter, unter derselben Adresse", () => {
    expect(new Set(LAGERBUCH_NAV.map((e) => e.key))).toEqual(new Set([
      "uebersicht", "entnahme", "auffuellen", "pruefen", "artikel", "verfall", "inventur", "bestellung", "inventuren",
      "lagerorte", "bundlager", "entnahmebox", "fahrzeuge", "taschen", "vorlagen", "zaehlung", "fachplaene",
      "geraete", "sauerstoff", "maengel", "checks", "bz", "journal", "statistik", "verbrauch",
      "ortsetiketten", "etiketten", "tokens", "import",
    ]));
  });

  it("zeigt jede Seite eines Bereichs als Reiter oder führt sie ausdrücklich als Knopf", () => {
    const bereiche = menuepunkte(LAGERBUCH_NAV).map((e) => e.key);
    const gezeigt = bereiche.flatMap((b) => bereichsreiter(b).map((e) => e.key));
    const fehlend = LAGERBUCH_NAV.filter((e) => e.unter && !gezeigt.includes(e.key)).map((e) => e.key);
    expect(fehlend.sort()).toEqual([...OHNE_REITER].sort());
    for (const e of LAGERBUCH_NAV) if (e.unter) expect(bereiche, e.key).toContain(e.unter);
    expect(bereichsreiter("fahrzeuge").map((e) => e.title)).toEqual(["Fahrzeuge", "Taschen", "Vorlagen"]);
    expect(bereichsreiter("uebersicht")).toEqual([]);
  });

  it("deklariert KEINEN Wurzeleintrag", () => {
    expect(LAGERBUCH_NAV.some((e) => e.href === "/")).toBe(false);
  });

  /*
   * ⚠️ DREI PRAEFIXE, NICHT MEHR EINES. „Entnahme" und „Check durchfuehren"
   * fuehren seit DRK-305 in den HELFER-Ast: dieselben Flaechen, die eine
   * Helferin nach dem Kaertchen-Scan sieht, nur ohne Kaertchen und ohne Bindung
   * an ein einzelnes Fahrzeug. „Auffuellen" fuehrt seit DRK-313 auf eine eigene
   * Flaeche im selben Stil, die ein Kaertchen NIE erreicht. Eine zweite Fassung
   * im Verwaltungsrahmen waere je eine zweite Wahrheit darueber, wie gebucht
   * und geprueft wird.
   *
   * Was UNVERAENDERT gilt und die eigentliche Zusage dieses Tests ist: die
   * AEUSZERE Pfadform. Ein `/m/lagerbuch`-Praefix wuerde auf dem Modul-Host
   * doppelt praefixiert (Falle 49).
   */
  it("traegt AUSSCHLIESZLICH die aeuszere Pfadform", () => {
    for (const e of LAGERBUCH_NAV) {
      expect(e.href, e.key).toMatch(/^\/(verwaltung|helfer|auffuellen)/);
      expect(e.href, e.key).not.toMatch(/^\/m\/lagerbuch/);
    }
  });

  it("hat eindeutige Schluessel und eindeutige Ziele", () => {
    expect(new Set(LAGERBUCH_NAV.map((e) => e.key)).size).toBe(LAGERBUCH_NAV.length);
    expect(new Set(LAGERBUCH_NAV.map((e) => e.href)).size).toBe(LAGERBUCH_NAV.length);
  });

  it("fuehrt weder kein-zugriff noch identitaeten", () => {
    const ziele = LAGERBUCH_NAV.map((e) => e.href).join(" ");
    expect(ziele).not.toMatch(/kein-zugriff|identitaeten/);
  });

  /*
   * Seit dem Phosphor-Umbau (core/shell/navIkonen.tsx) trägt jeder Eintrag ein
   * `ikon` — hier je Eintrag identisch mit `key`, weil beide dieselbe fachliche
   * Kategorie benennen. Ob NAV_IKONEN zu jedem dieser Schlüssel eine Komponente
   * kennt, prüft `core/shell/navIkonen.test.tsx`, nicht diese Datei — sie kennt
   * die Komponentenmap gar nicht (die liegt in einem "use client"-Modul, das
   * eine Server-gelesene Datei wie diese nicht laden darf).
   */
  it("trägt je Eintrag ein Zeichen und kein Feld außerhalb von SuiteNavItem", () => {
    for (const e of LAGERBUCH_NAV) {
      expect(e.ikon, e.key).toBeTruthy();
      // Positivliste statt exakter Feldmenge: `abschnitt` ist optional, trägt es
      // also nicht jeder Eintrag („Übersicht" steht vor der ersten Überschrift).
      // Die Liste ist genau die Feldmenge von `SuiteNavItem` — kein Eintrag darf
      // etwas tragen, das der Typ nicht vorsieht, insbesondere kein `icon`.
      expect(
        Object.keys(e).every((k) => ["key", "href", "title", "ikon", "abschnitt", "stichworte", "unter", "menueTitel"].includes(k)),
      ).toBe(true);
    }
  });

  /*
   * IDA-380 — „Springen zu" fand nur Menünamen. Die Stichworte sind die Wörter,
   * unter denen jemand sucht, bevor er unsere Beschriftung kennt; diese Fälle
   * sind die aus dem Befund.
   */
  it("führt die Suchwörter aus dem Befund an den fachlich passenden Einträgen", () => {
    const stichworte = new Map(LAGERBUCH_NAV.map((e) => [e.key, e.stichworte ?? []]));
    expect(stichworte.get("auffuellen")).toContain("Wareneingang");
    expect(stichworte.get("verfall")).toContain("aussondern");
    // Kein Stichwort ist zugleich eine sichtbare Beschriftung — sonst fände die
    // Suche zwei Ziele für ein Wort, das auf dem Bildschirm genau eines meint.
    const titel = new Set(LAGERBUCH_NAV.map((e) => e.title.toLowerCase()));
    for (const [key, woerter] of stichworte) {
      for (const w of woerter) expect(titel.has(w.toLowerCase()), `${key}: ${w}`).toBe(false);
    }
  });

  it('die Datei traegt kein "use client"', () => {
    const quelle = readFileSync("src/app/m/lagerbuch/_lib/nav.ts", "utf8");
    expect(quelle.slice(0, 200)).not.toMatch(/["']use client["']/);
  });
});

describe("aktiverEintrag gegen LAGERBUCH_NAV", () => {
  it.each([
    ["/verwaltung", "uebersicht", true],
    ["/m/lagerbuch/verwaltung", "uebersicht", true],
    ["/verwaltung/artikel", "artikel", true],
    ["/m/lagerbuch/verwaltung/journal", "journal", true],
    ["/verwaltung/bz", "bz", true],
  ])("%s -> %s", (pfad, schluessel, genau) => {
    expect(aktiverEintrag(pfad, LAGERBUCH_NAV)).toEqual({ schluessel, genau });
  });

  it.each([
    ["/verwaltung/bz/17/kontrolle", "bz"],
    ["/verwaltung/geraete/scan", "geraete"],
    ["/verwaltung/geraete/17", "geraete"],
    ["/verwaltung/checks/abc", "checks"],
    ["/verwaltung/fahrzeuge/42", "fahrzeuge"],
    ["/verwaltung/sauerstoff/7", "sauerstoff"],
    ["/verwaltung/vorlagen/3", "vorlagen"],
    ["/verwaltung/fachplaene/3", "fachplaene"],
    ["/verwaltung/bz/scan", "bz"],
    ["/verwaltung/bz/17", "bz"],
  ])("%s markiert den Elterneintrag %s als Abschnitt (IDA-392)", (pfad, schluessel) => {
    expect(aktiverEintrag(pfad, LAGERBUCH_NAV)).toEqual({ schluessel, genau: false });
  });

  it("die Uebersicht gewinnt NICHT gegen eine laengere Uebereinstimmung", () => {
    expect(aktiverEintrag("/verwaltung/artikel", LAGERBUCH_NAV)?.schluessel).toBe("artikel");
  });
});
