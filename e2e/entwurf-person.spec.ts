import { expect, test, type Page } from "@playwright/test";
import { devLogin, E2E_PORT, oeffneNutzermenue, wechsleAnmeldung } from "./fixtures";
import { E2E_TOKEN_HELFER, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * ENTWÜRFE GEHÖREN EINER PERSON (IDA-509): zwei Personen nacheinander im selben Browserprofil. Was Vitest nicht
 * sieht: dass das Wurzel-Layout die Marke wirklich stempelt, dass sie einem Seitenwechsel ohne Neuladen folgt,
 * und dass nach dem Abmelden nichts zurückgeschrieben wird.
 */
const HOST = "qr.localtest.me";
const ADMIN = `http://${HOST}:${E2E_PORT}/admin`;

const entwuerfe = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("iuk-entwurf:")));
const bezeichnung = (page: Page) => page.getByTestId("preset-form").first().locator('input[name="label"]');

async function tippeAlsA(page: Page) {
  await devLogin(page, { host: HOST, email: "a@localtest.me", groups: "qr-admin" });
  await page.goto(ADMIN);
  await page.waitForLoadState("networkidle");
  await bezeichnung(page).fill("Entwurf von A");
  await expect.poll(() => entwuerfe(page)).toEqual([expect.stringMatching(/^iuk-entwurf:k-[0-9a-f]{16}\|qr:preset:neu$/)]);
}

test("B sieht den Entwurf von A nicht, und er verschwindet vom Gerät", async ({ page }) => {
  await tippeAlsA(page);
  await page.reload();
  await expect(bezeichnung(page)).toHaveValue("Entwurf von A");

  await wechsleAnmeldung(page, { host: HOST, email: "b@localtest.me", groups: "qr-admin" });
  await page.goto(ADMIN);
  await page.waitForLoadState("networkidle");
  await expect(bezeichnung(page)).toHaveValue("");
  await expect.poll(() => entwuerfe(page)).toEqual([]);
});

test("Abmelden nimmt Entwürfe vom Gerät", async ({ page }) => {
  await tippeAlsA(page);
  // Die Umleitung danach zeigt auf AUTH_URL, und dort antwortet im Test niemand; geprüft wird der Weg bis hierher.
  await page.route("**/api/auth/oidc-signout", (r) => r.fulfill({ contentType: "text/html", body: "abgemeldet" }));
  await oeffneNutzermenue(page);
  await page.getByTestId("abmelden").click();
  await page.waitForURL(/oidc-signout/);
  await page.goto(`http://${HOST}:${E2E_PORT}/`);
  expect(await entwuerfe(page)).toEqual([]);
});

test("die Marke folgt der Zugangskarte ohne Neuladen und stimmt mit dem Server überein", async ({ page }) => {
  const stand = () => page.evaluate(async () => ({
    seite: document.documentElement.dataset.person,
    server: ((await (await fetch("/api/auth/person")).json()) as { person: string }).person,
  }));
  await page.goto(lagerbuchUrl("/"));
  await page.waitForLoadState("networkidle");
  expect(await stand()).toEqual({ seite: "", server: "" });
  await page.evaluate(() => { (window as { nichtNeuGeladen?: boolean }).nichtNeuGeladen = true; });
  await page.getByRole("textbox", { name: "Zugangscode" }).fill(E2E_TOKEN_HELFER);
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.waitForURL(/\/helfer$/);
  await expect.poll(async () => (await stand()).seite).toMatch(/^h-[0-9a-f]{16}$/);
  const danach = await stand();
  expect(danach.seite).toBe(danach.server);
  expect(
    await page.evaluate(() => (window as { nichtNeuGeladen?: boolean }).nichtNeuGeladen),
    "Die Seite wurde neu geladen, der Fall misst dann nicht mehr den Wechsel in der offenen Seite",
  ).toBe(true);
});
