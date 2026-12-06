import { test, expect, type Page } from "@playwright/test";
import { E2E_PORT, devLogin, klickeWennRuhig } from "./fixtures";

/**
 * DER WARTUNGSHINWEIS — Rundlauf von der Portal-Verwaltung bis zur Leiste auf jeder Seite.
 *
 * Wie `zeitzone.spec.ts` verstellt der Test eine SUITEWEITE Einstellung: `afterEach` schaltet den
 * Hinweis wieder aus, damit keine spätere Datei eine Leiste über ihren Knöpfen hat.
 */

const PORTAL = `http://portal.localtest.me:${E2E_PORT}`;
const TEXT = "Wartung heute ab 18 Uhr: Einsatzbereit ist dann für einige Stunden nicht erreichbar.";

async function speichere(page: Page, an: boolean, text?: string): Promise<void> {
  const formular = page.getByTestId("wartungshinweis-form");
  const schalter = formular.getByRole("switch");
  if ((await schalter.getAttribute("aria-checked")) !== String(an)) await klickeWennRuhig(schalter);
  if (text !== undefined) await formular.getByRole("textbox").fill(text);
  const antwort = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/admin"));
  await formular.getByRole("button", { name: /Speichern/ }).click();
  expect((await antwort).ok()).toBe(true);
}

test.afterEach(async ({ page }) => {
  await page.goto(`${PORTAL}/admin`);
  await speichere(page, false);
});

test("die Verwaltung schaltet den Wartungshinweis ein, und er passt aufs Telefon wie auf den Schreibtisch", async ({ page }) => {
  await devLogin(page, { host: "portal.localtest.me", groups: "admin", callbackPath: "/admin" });
  await expect(page.getByTestId("wartungshinweis")).toHaveCount(0);

  await speichere(page, true, TEXT);
  await page.goto(`${PORTAL}/`);
  const leiste = page.getByTestId("wartungshinweis");
  await expect(leiste).toContainText(TEXT);

  for (const breite of [320, 390, 1280]) {
    await page.setViewportSize({ width: breite, height: 740 });
    const masse = await page.evaluate(() => {
      const r = document.querySelector('[data-testid="wartungshinweis"]')!.getBoundingClientRect();
      return { links: r.left, rechts: r.right, unten: r.bottom, breite: innerWidth, hoehe: innerHeight, scroll: document.documentElement.scrollWidth };
    });
    expect(masse.links).toBeGreaterThanOrEqual(0);
    expect(masse.rechts).toBeLessThanOrEqual(masse.breite);
    expect(masse.unten).toBeLessThanOrEqual(masse.hoehe);
    expect(masse.scroll).toBeLessThanOrEqual(masse.breite);
    if (process.env.WARTUNGSHINWEIS_BILDER) {
      await page.waitForTimeout(600); // Einblenden abwarten
      await page.screenshot({ path: `${process.env.WARTUNGSHINWEIS_BILDER}/portal-${breite}.png` });
    }
  }

  // Geschlossen bleibt geschlossen, auch nach dem Neuladen — bis sich der Text ändert.
  await leiste.getByRole("button", { name: "Hinweis schließen" }).click();
  await expect(leiste).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("wartungshinweis")).toHaveCount(0);
});
