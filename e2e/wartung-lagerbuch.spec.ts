import { expect, test, type Page } from "@playwright/test";
import { devLogin, E2E_PORT, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import { E2E_FAHRZEUG_ANDERES_NAME } from "./helpers/lagerbuch";

/**
 * Geräte aus dem Lagerbuch in der Gerätewartung (IDA-477), am Telefon bei 320 und 390 px ohne Querscrollen:
 * das Spineboard aus `e2e/seed-lagerbuch.ts` (ein Objekt, kein Medizingerät) kommt per Haken herüber, steht
 * danach mit dem Fahrzeug des Lagerbuchs in der Liste, und in der Akte sind Name und Ort gesperrt. Dass
 * Medizingeräte von selbst kommen, prüfen die Unit-Tests (`wartung/_lib/lagerbuch.test.ts`).
 */
const HOST = "wartung.localtest.me";
const url = (p: string) => `http://${HOST}:${E2E_PORT}${p}`;
const SPINEBOARD = "E2E Spineboard";

async function ohneUeberlauf(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test("Spineboard per Haken übernehmen; Lagerbuch führt Name und Ort", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 320, height: 720 });
  await devLogin(page, { host: HOST, email: "admin@localtest.me", groups: "wartung-admin", callbackPath: "/geraete" });
  await page.goto(url("/geraete"));
  await warteAufGestreamteInhalte(page);
  await ohneUeberlauf(page);

  // Bei einer Wiederholung ist es schon übernommen.
  const knopf = page.getByRole("button", { name: "Aus dem Lagerbuch" });
  if (await knopf.isVisible()) {
    await klickeWennRuhig(knopf);
    const dialog = page.getByRole("dialog", { name: "Aus dem Lagerbuch" });
    await expect(dialog).toBeVisible();
    await ohneUeberlauf(page);
    await dialog.getByLabel("Technik", { exact: true }).check();
    await dialog.getByLabel("Geräteart").click();
    await klickeWennRuhig(page.locator(".ant-select-item-option", { hasText: "Heizung" }));
    await dialog.getByRole("checkbox", { name: new RegExp(SPINEBOARD) }).check();
    await klickeWennRuhig(dialog.getByRole("button", { name: "Übernehmen" }));
    await expect(dialog).toBeHidden();
  }

  const zeile = page.getByRole("link", { name: new RegExp(SPINEBOARD) }).first();
  await expect(zeile).toBeVisible();
  await expect(page.getByText(E2E_FAHRZEUG_ANDERES_NAME).first()).toBeVisible();

  await page.setViewportSize({ width: 390, height: 720 });
  await ohneUeberlauf(page);

  await klickeWennRuhig(zeile);
  await page.waitForURL(/\/geraete\/[0-9a-f-]{36}$/);
  await warteAufGestreamteInhalte(page);
  await expect(page.getByText("Lagerbuch", { exact: true }).first()).toBeVisible();
  await ohneUeberlauf(page);
});
