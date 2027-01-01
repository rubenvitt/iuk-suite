import { test, expect } from "@playwright/test";
import { devLogin, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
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
      await klickeWennRuhig(page.getByRole("button", { name: "Bearbeiten" }));
      const fach = page.getByRole("combobox", { name: "Fach" });
      await fach.fill("");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Speichern", exact: true }).click();

      const formular = page.locator("[data-rolle='stammdaten-form']");
      await expect(formular.getByRole("alert")).toContainText("Fach");
      await expect(formular).not.toContainText("markierten Felder");
      await expect(fach).toHaveAttribute("aria-invalid", "true");
      await expect(formular.locator(".ant-select-status-error")).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

      await fach.fill("A");
      await expect(formular.locator(".ant-select-status-error")).toHaveCount(0);
    });
  }

  test("Tippen im Auswahlfeld stellt den Wortanfang nach oben", async ({ page }) => {
    await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
    await page.goto(lagerbuchUrl("/verwaltung/sauerstoff"));
    await warteAufGestreamteInhalte(page);
    await klickeWennRuhig(page.getByRole("button", { name: "Neue Sauerstoffflasche" }));
    const standort = page.getByRole("combobox", { name: "Standort" });
    await standort.click();
    const optionen = page.locator(".ant-select-item-option");
    const alle = await optionen.count();
    await standort.fill("hand");
    await expect(optionen.first()).toContainText(/^Hand/);
    expect(await optionen.count()).toBeLessThan(alle);
  });
});
