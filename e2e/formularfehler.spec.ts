import { test, expect } from "@playwright/test";
import { E2E_PORT, devLogin, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * EIN FEHLER SAGT, WAS FEHLT, UND MARKIERT DAS FELD; AUSWAHLFELDER FILTERN BEIM TIPPEN (IDA-537).
 * Der Anlass: die Stammdaten einer Flasche ohne Fach meldeten „Bitte die markierten Felder prüfen.“,
 * und markiert war nichts. Beide Fälle schreiben nichts in die Datenbank.
 */
test.describe("Fehlermeldung und Auswahlfeld", () => {
  for (const breite of [320, 1280]) {
    test(`fehlendes Fach ist benannt und markiert (${breite} px)`, async ({ page }) => {
      await page.setViewportSize({ width: breite, height: 900 });
      await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
      await page.goto(lagerbuchUrl("/verwaltung/sauerstoff/e2e-o2"));
      await warteAufGestreamteInhalte(page);
      const formular = page.locator("[data-rolle='stammdaten-form']");
      await klickeWennRuhig(formular.getByRole("button", { name: "Speichern", exact: true }));

      await expect(formular.getByRole("alert")).toContainText("Fach");
      await expect(formular).not.toContainText("markierten Felder");
      const fach = formular.getByLabel("Fach", { exact: true });
      const markiert = formular.locator("[aria-invalid='true'], [data-ungueltig]");
      await expect(fach).toHaveAttribute("aria-describedby", /./);
      await expect(markiert).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

      if (await fach.getByRole("button").count() > 0) await fach.getByRole("button").first().click();
      else await fach.fill("A");
      await expect(markiert).toHaveCount(0);
    });
  }

  // Seit IDA-538 hat das Lagerbuch dafür kein Auswahlfeld mehr; die Vorgabe gilt suiteweit.
  test("Tippen im Auswahlfeld stellt den Wortanfang nach oben", async ({ page }) => {
    await devLogin(page, { host: "portal.localtest.me", groups: "admin", callbackPath: "/admin" });
    await page.goto(`http://portal.localtest.me:${E2E_PORT}/admin`);
    await warteAufGestreamteInhalte(page);
    const zone = page.getByRole("combobox", { name: "Zeitzone der Suite" });
    await klickeWennRuhig(zone);
    await zone.fill("ind");
    // „America/Indiana…“ steht im Alphabet davor, trifft aber nur an zweiter Stelle.
    const optionen = page.locator(".ant-select-item-option");
    await expect(optionen.filter({ hasNotText: /ind/i })).toHaveCount(0);
    // Die Liste ist virtuell und steht beim Öffnen an der gespeicherten Zone: erst ganz nach oben.
    await optionen.first().hover();
    await page.mouse.wheel(0, -20_000);
    await expect(optionen.first()).toContainText(/^Indian/);
  });
});
