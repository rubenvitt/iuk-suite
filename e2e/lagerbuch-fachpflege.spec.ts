import { test, expect, type Page } from "@playwright/test";
import { devLogin, klickeWennRuhig, warteAufGestreamteInhalte, warteAufSpaltenaufteilung } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * IDA-538 — DAS FACHBLATT im echten Browser: anlegen, benennen, füllen, zurücknehmen.
 *
 * Vitest prüft jede Tat einzeln. Was nur hier auffällt: dass nach dem Umbenennen der nächste Griff
 * das NEUE Fach trifft, obwohl das Blatt noch nachlädt, und dass auf keiner Breite etwas übersteht.
 *
 * ⚠️ Der erste Test schreibt und räumt hinter sich auf; er arbeitet auf einer eigenen, stillgelegten
 * Einheit (`fachpflegeFixtures` im Seed) und hält deshalb auch einen Wiederholungslauf aus.
 */
const BLATT = "/verwaltung/fahrzeuge/e2e-fach-fahrzeug";
const meldung = (page: Page) => page.locator("[data-rolle='fach-meldung']");

async function oeffne(page: Page, pfad: string): Promise<void> {
  const antwort = await page.goto(lagerbuchUrl(pfad));
  expect(antwort!.status()).toBe(200);
  await warteAufGestreamteInhalte(page);
  await page.locator("[data-rolle='fachblatt']").waitFor();
  await warteAufSpaltenaufteilung(page);
}

test.describe("Fachblatt", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
  });

  test("Fach anlegen, benennen, füllen, zurücknehmen, löschen", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await oeffne(page, BLATT);
    const name = `Dachfach ${Date.now() % 100000}`;

    await klickeWennRuhig(page.getByRole("button", { name: "Fach", exact: true }));
    await expect(meldung(page)).toContainText("angelegt");
    const feld = page.getByLabel("Name des Fachs");
    await expect(feld).toBeFocused();
    await feld.fill(name);
    await feld.press("Enter");
    await expect(meldung(page)).toContainText(`Heißt jetzt ${name}`);

    // Sofort weiter, ohne auf das nachgeladene Blatt zu warten.
    await page.getByLabel("Material oder Gerät hinzufügen").fill("E2E Check Kompressen");
    await page.locator("[data-rolle='vorschlaege'] button").first().click();
    await expect(meldung(page)).toContainText(`in ${name}`);
    const zeile = page.locator("[data-rolle='position']");
    await expect(zeile).toHaveCount(1);

    await zeile.getByRole("button", { name: /mehr$/ }).click();
    await expect(meldung(page)).toContainText("Soll 2");
    await expect(zeile.getByRole("textbox")).toHaveValue("2");
    await meldung(page).getByRole("button", { name: "Rückgängig" }).click();
    await expect(meldung(page)).toContainText("Rückgängig gemacht");
    await expect(zeile.getByRole("textbox")).toHaveValue("1");

    await zeile.getByRole("button").first().click();
    await page.getByRole("button", { name: "Streichen" }).click();
    await expect(zeile).toHaveCount(0);
    await page.getByLabel(`Aktionen für ${name}`).click();
    await page.getByRole("menuitem", { name: "Fach löschen" }).click();
    await expect(page.getByRole("button", { name: new RegExp(name) })).toHaveCount(0);
  });

  for (const breite of [320, 390, 834, 1280]) {
    test(`steht bei ${breite}px ohne Überlauf, Menge und Soll lesbar`, async ({ page }) => {
      await page.setViewportSize({ width: breite, height: 844 });
      await oeffne(page, "/verwaltung/fahrzeuge/e2e-verfall-fahrzeug?fach=-nirgends-");
      const zeile = page.locator("[data-rolle='position']").first();
      await expect(zeile).toBeVisible();
      const mass = await zeile.evaluate((el) => {
        const soll = el.querySelector("input")!.getBoundingClientRect();
        return {
          ueber: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          sollRechts: soll.right, sollPx: parseFloat(getComputedStyle(el.querySelector("input")!).fontSize),
          knopf: Math.min(...[...el.querySelectorAll("button")].map((k) => k.getBoundingClientRect().height)),
          sicht: document.documentElement.clientWidth,
        };
      });
      expect(mass.ueber).toBeLessThanOrEqual(0);
      expect(mass.sollRechts).toBeLessThanOrEqual(mass.sicht);
      expect(mass.sollPx).toBeGreaterThanOrEqual(16);
      expect(mass.knopf).toBeGreaterThanOrEqual(44);
    });
  }
});
