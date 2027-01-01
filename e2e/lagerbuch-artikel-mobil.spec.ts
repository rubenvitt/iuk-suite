import { expect, test, type Page } from "@playwright/test";
import { devLogin, warteAufGestreamteInhalte, warteAufSpaltenaufteilung } from "./fixtures";
import { E2E_LAST_ANZAHL, E2E_LAST_PRAEFIX, LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";
import { zeileMit, zeilen } from "./helpers/verwaltung";

/**
 * DIE ARTIKELLISTE AUF TELEFON UND SCHREIBTISCH (DRK-334, DRK-451, IDA-380, seit IDA-538 eine Liste).
 *
 * Nur ein echter Browser sieht es: jsdom rechnet keine Kästen und wertet keine Media Query aus.
 * Gemessen wird an jeder Zeile, mit den Lastartikeln des Seeds (`E2E_LAST_ANZAHL`): der frühere
 * Fehler traf genau die Artikel mit viel Text daneben, nicht den ersten.
 */
async function artikelseite(page: Page): Promise<void> {
  const antwort = await page.goto(lagerbuchUrl("/verwaltung/artikel"));
  expect(antwort?.status(), "/verwaltung/artikel: HTTP").toBe(200);
  await warteAufGestreamteInhalte(page);
  await warteAufSpaltenaufteilung(page);
  await page.waitForLoadState("networkidle");
  expect(await zeilen(page).count(), "ohne lange Liste misst der Test nichts").toBeGreaterThan(E2E_LAST_ANZAHL);
}

test.describe("Artikelliste", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung/artikel" });
  });

  for (const breite of [320, 390, 834, 1280]) {
    test(`bei ${breite}px läuft nichts über, Name und Bestand sind lesbar`, async ({ page }) => {
      await page.setViewportSize({ width: breite, height: 844 });
      await artikelseite(page);
      const befund = await page.evaluate(() => ({
        ueber: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        fehler: [...document.querySelectorAll<HTMLElement>("[data-zeile]")].flatMap((z) => {
          const haupt = z.firstElementChild!.getBoundingClientRect();
          const rand = document.documentElement.clientWidth;
          const raus = [...z.querySelectorAll("*")].some((k) => k.getBoundingClientRect().right > rand + 1);
          const probleme: string[] = [];
          if (haupt.width < 80) probleme.push(`Name ${haupt.width}px: ${z.textContent}`);
          if (haupt.height < 44) probleme.push(`Tippfläche ${haupt.height}px: ${z.textContent}`);
          if (raus) probleme.push(`ragt hinaus: ${z.textContent}`);
          return probleme;
        }),
      }));
      expect(befund.ueber, "waagerechter Überlauf").toBeLessThanOrEqual(0);
      expect(befund.fehler).toEqual([]);

      // Kein zweiter Scroller und keine Deckelung: das Ende der Liste ist erreichbar.
      const letzte = zeilen(page).last();
      await letzte.scrollIntoViewIfNeeded();
      await expect(letzte).toBeInViewport();
    });
  }

  test("am Telefon findet die Suche, und die Werkzeuge stehen im ersten Bild", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await artikelseite(page);
    await expect(page.getByRole("button", { name: "Weitere Aktionen" })).toBeInViewport();
    await page.getByRole("searchbox").fill("zzz last 007");
    await expect(zeilen(page)).toHaveCount(1);
    await expect(zeileMit(page, `${E2E_LAST_PRAEFIX} 007`)).toBeVisible();
    await page.getByRole("searchbox").fill("gibtesnicht-zzz");
    await expect(page.getByText("Kein Treffer", { exact: true })).toBeVisible();
  });
});
