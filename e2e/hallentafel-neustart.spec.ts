import { expect, test } from "@playwright/test";
import { devLogin, E2E_PORT, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import { cloudTauglichUse } from "./helpers/cloud";

/**
 * Der Bildschirm in der Halle startet neu, während die App weg ist (IDA-503). Service Worker brauchen einen sicheren
 * Kontext, `http://*.localtest.me` ist keiner: der Schalter stellt HTTPS nach, `channel: "chromium"` wie in
 * `abstimmen.spec.ts`.
 */
const HOST = "fahrzeuge.localtest.me";
const BASIS = `http://${HOST}:${E2E_PORT}`;
test.use(cloudTauglichUse({ channel: "chromium", launchOptions: { args: [`--unsafely-treat-insecure-origin-as-secure=${BASIS}`] } }));

test("Neustart ohne App: die letzte Tafel mit Hinweis, danach wieder die echte", async ({ page, browser }) => {
  const bezeichnung = `Neustart ${Date.now() % 100_000}`;
  await devLogin(page, { host: HOST, groups: "fahrzeuge-admin", callbackPath: "/tafel" });
  await page.goto(`${BASIS}/tafel`);
  await warteAufGestreamteInhalte(page);
  await page.getByLabel("Neuer Link").fill(bezeichnung);
  await klickeWennRuhig(page.getByRole("button", { name: "Link anlegen" }));
  const adresse = (await page.getByTestId("neuer-hallenlink").textContent())!;

  const bildschirm = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const erster = await bildschirm.newPage();
  await erster.goto(adresse);
  expect(await erster.evaluate(() => window.isSecureContext)).toBe(true);
  await expect.poll(() => erster.evaluate(async () => Boolean(await caches.match(location.href)))).toBe(true);
  const zeilen = await erster.locator("tbody tr").count();
  expect(zeilen).toBeGreaterThan(0);
  await erster.close();

  await bildschirm.setOffline(true);
  const zweiter = await bildschirm.newPage();
  const fehlt: string[] = [];
  zweiter.on("requestfailed", (r) => { if (new URL(r.url()).pathname.startsWith("/_next/")) fehlt.push(r.url()); });
  await zweiter.goto(adresse);
  await expect(zweiter.getByRole("heading", { name: "Fahrzeuge · Termine" })).toBeVisible();
  // Uhr und Hinweis kommen erst aus dem laufenden Skript: die Seite ist kein Standbild.
  await expect(zweiter.locator("[data-rolle='hallen-uhr']")).toHaveText(/\d{2}:\d{2}/);
  await expect(zweiter.getByRole("status")).toContainText(/Keine Verbindung seit \d{2}:\d{2} Uhr/);
  await expect(zweiter.locator("tbody tr").first()).toBeVisible();
  expect(await zweiter.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
  expect(fehlt).toEqual([]);

  await bildschirm.setOffline(false);
  await zweiter.reload();
  await expect(zweiter.locator("[data-rolle='hallen-uhr']")).toHaveText(/\d{2}:\d{2}/);
  await expect(zweiter.getByRole("status")).toHaveCount(0);

  // Widerrufen: die Seite ist weg, auch die gespeicherte.
  await page.goto(`${BASIS}/tafel`);
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: `Link widerrufen: ${bezeichnung}` }));
  await page.getByRole("button", { name: "Widerrufen", exact: true }).click();
  await expect(page.getByRole("button", { name: `Link widerrufen: ${bezeichnung}` })).toHaveCount(0);
  expect((await zweiter.goto(adresse))?.status()).toBe(404);
  await expect.poll(() => zweiter.evaluate(async () => (await caches.keys()).length)).toBe(0);
  await bildschirm.close();
});
