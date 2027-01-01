// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { clickElement, mount, query, unmount } from "@/app/m/qr/_lib/test-dom";
import type { StatistikDaten } from "../../../_lib/lesepfade/statistik";

const ersetze = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: ersetze }),
  usePathname: () => "/verwaltung/statistik",
}));

const { StatistikFlaeche } = await import("./StatistikFlaeche");

/**
 * jsdom misst 0×0, und `ResponsiveContainer` zeichnet dann nichts. Derselbe
 * Größen-Stub wie in `core/charts/charts.test.tsx`.
 */
const groesse = { clientWidth: 800, clientHeight: 280 };

beforeAll(() => {
  for (const [name, wert] of Object.entries(groesse)) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => wert });
  }
});

afterAll(() => {
  // Der eigene Eintrag verdeckt nur den von `Element.prototype`.
  for (const name of Object.keys(groesse)) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
});
afterEach(async () => {
  await unmount();
  ersetze.mockReset();
});

const MONATE = [
  { schluessel: "2026-09", label: "Sep 26" },
  { schluessel: "2026-10", label: "Okt 26" },
];

function leer(): StatistikDaten {
  return {
    monate: MONATE, tage: 45, artikel: [], kategorien: [], einheiten: [],
    bewegungen: [], bestandsDeltas: [], vorschauMonate: MONATE, verfall: [], einheitenVerfallWarnend: 0,
  };
}

function mitDaten(): StatistikDaten {
  return {
    ...leer(),
    artikel: [
      { id: "a1", name: "Verbandpäckchen", einheit: "Stk.", kategorie: "Verband", kategorieSchluessel: "verband",
        aktiv: true, handlager: 30, einheiten: 4, startHandlager: 40, startEinheiten: 0 },
      { id: "a2", name: "NaCl 500 ml", einheit: "Fl.", kategorie: null, kategorieSchluessel: null,
        aktiv: true, handlager: 5, einheiten: 0, startHandlager: 5, startEinheiten: 0 },
    ],
    kategorien: [{ schluessel: "verband", label: "Verband" }],
    einheiten: [{ id: "rtw", label: "RTW 1 · Fahrzeug", aktiv: true }],
    bewegungen: [
      { m: 0, a: "a1", o: null, art: "regal", n: 6 },
      { m: 1, a: "a1", o: "rtw", art: "einheit", n: 2 },
      { m: 0, a: "a1", o: "rtw", art: "nachschub", n: 4 },
      { m: 1, a: "a2", o: null, art: "regal", n: 1 },
    ],
    bestandsDeltas: [{ m: 0, a: "a1", b: "handlager", n: -10 }, { m: 0, a: "a1", b: "einheiten", n: 4 }],
  };
}

const text = () => document.body.textContent ?? "";

const knopf = (t: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === t)!;
const ansicht = (t: string) => clickElement(knopf(t));
const diagramme = () => document.querySelectorAll(".recharts-wrapper").length;
const alle = ["Verbrauch", "Artikel", "Fahrzeuge", "Ausgesondert", "Läuft ab", "Bestand"];

describe("StatistikFlaeche", () => {
  it("zeigt ohne Buchungen in keiner Ansicht ein leeres Achsenkreuz", async () => {
    await mount(<StatistikFlaeche daten={leer()} zeitraum={12} />);
    expect(text()).toContain("Nichts verbraucht");
    for (const a of alle) {
      await ansicht(a);
      expect(diagramme(), a).toBe(0);
    }
  });

  it("zeichnet den Verbrauch und listet die Artikel", async () => {
    await mount(<StatistikFlaeche daten={mitDaten()} zeitraum={12} />);
    expect(diagramme()).toBe(1);
    await ansicht("Artikel");
    expect(text()).toContain("Verbandpäckchen");
    await ansicht("Fahrzeuge");
    expect(text()).toContain("RTW 1");
  });

  it("legt den Zeitraum in die Adresse", async () => {
    await mount(<StatistikFlaeche daten={mitDaten()} zeitraum={12} />);
    await clickElement(knopf("Filter"));
    await clickElement(knopf("6 Monate"));
    expect(ersetze).toHaveBeenCalledWith("/verwaltung/statistik?monate=6", { scroll: false });
  });

  it("zeigt einen gewählten Filter neben dem Knopf und nimmt ihn dort weg", async () => {
    await mount(<StatistikFlaeche daten={mitDaten()} zeitraum={12} />);
    await clickElement(knopf("Filter"));
    await clickElement(knopf("Verband"));
    const weg = query("button[aria-label='Filter Verband entfernen']");
    await clickElement(weg);
    expect(document.querySelector("button[aria-label='Filter Verband entfernen']")).toBeNull();
  });
});

describe("StatistikFlaeche — Quelltext", () => {
  const quelle = readFileSync("src/app/m/lagerbuch/verwaltung/(arbeit)/statistik/StatistikFlaeche.tsx", "utf8");

  it("faerbt nie mit dem Suite-Rot (Falle 3) und nie ueber antd-Token (Falle 2)", () => {
    expect(quelle).not.toContain("#c8000f");
    expect(quelle).not.toContain("colorPrimary");
    expect(quelle).not.toContain("useToken");
    expect(quelle).not.toContain("--ant-");
  });

  it("setzt kein `size` auf Bedienelemente (Falle 4)", () => {
    expect(quelle).not.toMatch(/\bsize=/);
  });
});
