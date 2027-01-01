import { expect, test } from "@playwright/test";
import { devLogin, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * IDA-479 — die Verbrauchsseite im echten Browser: Server Component mit Client-Insel (Fallen 1, 6,
 * 7, 9 ergäben einen HTTP 500, den Vitest nicht sieht) und kein seitliches Scrollen am Telefon.
 *
 * ⚠️ KEINE ZAHLENZUSAGE GEGEN DEN SEED (alle Specs teilen eine Datenbank). Die Zahlen prüft
 * `_lib/lesepfade/verbrauch.test.ts`.
 */
test.describe("lagerbuch — Verbrauch (IDA-479)", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  for (const breite of [1280, 390, 320]) {
    test(`laedt mit HTTP 200 ohne seitliches Scrollen (${breite}px)`, async ({ page }) => {
      await page.setViewportSize({ width: breite, height: breite > 768 ? 900 : 844 });
      const antwort = await page.goto(lagerbuchUrl("/verwaltung/verbrauch"));
      expect(antwort?.status()).toBe(200);
      await warteAufGestreamteInhalte(page);
      await expect(page.getByRole("heading", { name: "Verbrauch", level: 1 })).toBeVisible();
      await expect(page.getByRole("button", { name: "Excel", exact: true })).toBeVisible();

      const masse = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(masse.scroll, "kein seitliches Scrollen").toBe(masse.client);
    });
  }

  test("Zeitraum und Ort stehen in der Adresse", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/verbrauch?von=2026-12-12&bis=2026-12-13"));
    expect(antwort?.status()).toBe(200);
    await warteAufGestreamteInhalte(page);
    await klickeWennRuhig(page.getByRole("button", { name: "Filter", exact: false }).first());
    await expect(page.getByLabel("Zeitraum von")).toHaveValue("12.12.2026");
    await expect(page.getByLabel("Zeitraum bis")).toHaveValue("13.12.2026");
  });
});
