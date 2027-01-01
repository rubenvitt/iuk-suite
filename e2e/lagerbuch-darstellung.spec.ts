import { expect, test, type Page } from "@playwright/test";
import { devLogin, warteAufDarstellung, warteAufSpaltenaufteilung } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * IDA-241 — DREI DARSTELLUNGSFEHLER DER VERWALTUNG, die nur ein echter Browser
 * misst: Tippzielhöhe, Umbruch im Spaltenkopf, Tabellenbreite. jsdom rechnet
 * kein Layout; jede der drei Zusagen ginge dort still durch.
 *
 * Jede Messung bestätigt VORHER, dass sie etwas misst (Anzahl > 0) — eine leere
 * Fundmenge bestünde jede Zusicherung (Vorbild `lagerbuch-mobil.spec.ts`).
 */

async function oeffne(page: Page, pfad: string): Promise<void> {
  await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE });
  const antwort = await page.goto(lagerbuchUrl(pfad));
  expect(antwort?.status(), `${pfad}: HTTP`).toBe(200);
  await warteAufSpaltenaufteilung(page);
  await warteAufDarstellung(page);
  await page.waitForLoadState("networkidle");
}

/** Höhe jedes GERENDERTEN Treffers; Nulldimensionen sind nicht im Bild. */
async function zielHoehen(page: Page, wahl: string): Promise<{ text: string; h: number }[]> {
  return page.evaluate((w) =>
    [...document.querySelectorAll<HTMLElement>(w)]
      .map((el) => ({ text: (el.textContent ?? "").trim().slice(0, 30), h: el.getBoundingClientRect().height }))
      .filter((z) => z.h > 0), wahl);
}

const NAMENSLINKS = [
  { pfad: "/verwaltung/fahrzeuge", wahl: '.ant-layout-content a[href^="/verwaltung/fahrzeuge/"]', was: "Fahrzeugliste" },
  { pfad: "/verwaltung", wahl: '.ant-layout-content a[href*="?artikel="]', was: "Was steht an" },
] as const;

for (const breite of [390, 1280] as const) {
  test.describe(`Namenslinks bei ${breite}px`, () => {
    test.use({ viewport: { width: breite, height: breite === 390 ? 844 : 800 } });
    for (const { pfad, wahl, was } of NAMENSLINKS) {
      test(`${was}: jeder Namenslink ist mindestens 44 px hoch`, async ({ page }) => {
        await oeffne(page, pfad);
        const hoehen = await zielHoehen(page, wahl);
        expect(hoehen.length, `${was} muss Namenslinks tragen, sonst misst der Test nichts`).toBeGreaterThan(0);
        expect(hoehen.filter((z) => z.h < 44).map((z) => `${z.text} ${Math.round(z.h)}px`)).toEqual([]);
      });
    }
  });
}

test.describe("Journal", () => {
  for (const breite of [320, 390, 834, 1440]) {
    test(`bei ${breite}px läuft keine Zeile über, und die Menge steht im Bild`, async ({ page }) => {
      await page.setViewportSize({ width: breite, height: 900 });
      await oeffne(page, "/verwaltung/journal");
      const befund = await page.evaluate(() => {
        const sicht = document.documentElement.clientWidth;
        const zeilen = [...document.querySelectorAll<HTMLElement>("[data-zeile]")];
        return {
          anzahl: zeilen.length,
          ueber: document.documentElement.scrollWidth - sicht,
          raus: zeilen.filter((z) => [...z.querySelectorAll("*")].some((k) => k.getBoundingClientRect().right > sicht + 1)).map((z) => z.textContent),
        };
      });
      expect(befund.anzahl).toBeGreaterThan(5);
      expect(befund.ueber).toBeLessThanOrEqual(0);
      expect(befund.raus).toEqual([]);
    });
  }
});
