import { test, expect } from "@playwright/test";
import { devLogin, E2E_PORT, oeffneAlleApps } from "./fixtures";

test("anonymous beta host renders minimal shell WITH suite header", async ({ page }) => {
  // BEWUSSTE AENDERUNG (Suite-Chrome): `minimal` hatte vorher keine Kopfzeile.
  // Wer in einem minimal-Modul sasz, kam ohne Adressleiste in kein anderes.
  // Anonym zeigt der Drawer keine Modulliste, sondern Anmelden — geprueft in
  // src/core/shell/SuiteNav.test.tsx.
  await page.goto(`http://beta.localtest.me:${E2E_PORT}/`);
  await expect(page.getByTestId("minimal-shell")).toBeVisible();
  await expect(page.getByTestId("beta-content")).toBeVisible();
  await expect(page.getByTestId("suite-header")).toBeVisible();
});

test("kiosk host renders fullscreen, no chrome", async ({ page }) => {
  await page.goto(`http://kioskdemo.localtest.me:${E2E_PORT}/`);
  await expect(page.getByTestId("kiosk-shell")).toBeVisible();
  await expect(page.getByTestId("suite-header")).toHaveCount(0);
});

test("der Bildoptimierer ist auf jedem Host aus, statische Bilder kommen direkt (IDA-518)", async ({ request }) => {
  const statisch = "/login/tag.jpg";
  for (const host of ["portal", "abstimmen", "lagerbuch", "files", "beta", "unbekannt"]) {
    const basis = `http://${host}.localtest.me:${E2E_PORT}`;
    for (const url of [statisch, "/m/abstimmen/ergebnis/zeichen/bild.png"]) {
      const antwort = await request.get(`${basis}/_next/image?url=${encodeURIComponent(url)}&w=1200&q=75`);
      expect(antwort.status(), `${host} ${url}`).toBe(404);
    }
    const direkt = await request.get(`${basis}${statisch}`);
    expect(direkt.status(), host).toBe(200);
    expect(direkt.headers()["content-type"], host).toContain("image/");
  }
});

test("alpha requires the alpha-users group", async ({ page }) => {
  // logged in WITHOUT the group -> forbidden
  await devLogin(page, { host: "portal.localtest.me", groups: "" });
  const res = await page.goto(`http://alpha.localtest.me:${E2E_PORT}/`);
  expect(res?.status()).toBe(403);
});

test("SSO: one login serves alpha + gamma; switcher reflects groups", async ({ page }) => {
  await devLogin(page, { host: "alpha.localtest.me", groups: "alpha-users", callbackPath: "/" });
  // now on alpha, full shell, content visible (no second login)
  await expect(page.getByTestId("alpha-content")).toBeVisible();
  await expect(page.getByTestId("suite-header")).toBeVisible();
  // cross to gamma host (auth-required, no group) WITHOUT logging in again — proves the cookie
  // set on .localtest.me carries the session across subdomains
  await page.goto(`http://gamma.localtest.me:${E2E_PORT}/`);
  await expect(page.getByTestId("gamma-content")).toBeVisible();
  await expect(page.getByTestId("suite-header")).toBeVisible();
  // switcher contains Alpha (group present)
  // Der App-Wechsel hängt seit dem Navigations-Umbau am Modultitel, nicht mehr
  // an einer Knopfreihe: erst öffnen, dann prüfen. Die Zusage dahinter ist
  // unverändert — die Session trägt `alpha-users`, also steht Alpha drin.
  const panel = await oeffneAlleApps(page);
  await expect(panel.getByRole("link", { name: /Alpha/ })).toBeVisible();
});
