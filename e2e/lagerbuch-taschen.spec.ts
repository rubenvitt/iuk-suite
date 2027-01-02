import { test, expect, type Page } from "@playwright/test";
import { devLogin, warteAufGestreamteInhalte, warteAufSpaltenaufteilung } from "./fixtures";
import { E2E_TOKEN_CHECK, LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl, vollcheckWaehlen } from "./helpers/lagerbuch";

/**
 * IDA-540 — DAS FAHRZEUG UND JEDE TASCHE ALS EIGENER ABSCHNITT, im echten Browser.
 *
 * Jsdom kennt kein CSS: dass am Telefon genau EIN Umriss steht und auf dem Tablet alle nebeneinander,
 * dass die geschlossenen Zeilen dort entfallen und dass nichts übersteht, sieht nur dieser Test.
 */
async function check(page: Page) {
  await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_CHECK}`));
  await page.goto(lagerbuchUrl("/helfer/check?fz=e2e-taschen-fahrzeug"));
  await vollcheckWaehlen(page);
  await expect(page.locator("[data-rolle='zaehlliste']")).toBeVisible();
  await warteAufGestreamteInhalte(page);
}
const ueberlauf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const rucksack = (page: Page) => page.locator("[data-rolle='ort'][data-ort='Rucksack']");

for (const breite of [320, 390]) {
  test(`Telefon ${breite}px: ein Umriss zur Zeit, die Tasche öffnet sich mit ihrem`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 844 });
    await check(page);
    const umrisse = page.locator("[data-rolle='lagekarte']:visible");
    await expect(umrisse).toHaveCount(1);
    await expect(rucksack(page)).toContainText("0 von 2 Fächern");
    expect(await ueberlauf(page)).toBeLessThanOrEqual(0);

    await rucksack(page).click();
    await expect(umrisse).toHaveCount(1);
    await expect(umrisse).toHaveAttribute("aria-label", "Rucksack");
    await expect(page.getByRole("button", { name: /^Hauptfach/ }).last()).toBeVisible();
    expect(await ueberlauf(page)).toBeLessThanOrEqual(0);
  });
}

test("Tablet: alle Umrisse nebeneinander, antippen wechselt den Ort", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await check(page);
  const umrisse = page.locator("[data-rolle='orte'] svg");
  await expect(umrisse).toHaveCount(2);
  const [a, b] = [(await umrisse.first().boundingBox())!, (await umrisse.last().boundingBox())!];
  expect(b.x).toBeGreaterThan(a.x + a.width - 1);
  await expect(page.locator("button[data-rolle='ort']:visible")).toHaveCount(0);

  await page.locator("[data-rolle='orte']").getByRole("button", { name: /^Rucksack/ }).last().click();
  await expect(rucksack(page)).toHaveAttribute("data-offen", "true");
  expect(await ueberlauf(page)).toBeLessThanOrEqual(0);
});

test("Verwaltung: aus einem Fach wird eine Tasche, Ziehen öffnet sie nicht", async ({ page }) => {
  await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge/e2e-taschen-fahrzeug"));
  await warteAufGestreamteInhalte(page);
  await warteAufSpaltenaufteilung(page);
  const blatt = page.locator("[data-rolle='fachblatt']");
  const meldung = page.locator("[data-rolle='fach-meldung']");
  const orte = blatt.getByRole("group", { name: "Ort" });
  const name = `Koffer ${Date.now() % 100000}`;

  await blatt.getByRole("button", { name: "Fach", exact: true }).click();
  const feld = page.getByLabel("Name des Fachs");
  await expect(feld).toBeFocused();
  await feld.fill(name);
  await feld.press("Enter");
  await expect(meldung).toContainText(`Heißt jetzt ${name}`);
  await blatt.getByRole("button", { name: "Als Tasche einrichten" }).click();
  await blatt.getByRole("group", { name: "Umriss der Tasche" }).getByRole("button", { name: "Koffer" }).click();
  await expect(meldung).toContainText("ist jetzt eine Tasche");
  await expect(orte.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
  await expect(blatt.getByRole("button", { name: /Deckel/ }).first()).toBeVisible();

  await orte.getByRole("button", { name: "E2E Taschen-RTW" }).click();
  await blatt.getByRole("button", { name: "Anordnen" }).click();
  const kasten = blatt.locator("[data-rolle='skizze'] g[role='button'][data-tasche]", { hasText: "Koffer" });
  const k = (await kasten.boundingBox())!;
  await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(k.x + k.width / 2 + i * 8, k.y + k.height / 2 - i * 4);
  await page.mouse.up();
  await expect(meldung).toContainText(`${name} verschoben`);
  await expect(orte.getByRole("button", { name: "E2E Taschen-RTW" })).toHaveAttribute("aria-pressed", "true");

  await blatt.getByRole("button", { name: "Fertig", exact: true }).click();
  await orte.getByRole("button", { name }).click();
  await page.getByLabel(`Aktionen für ${name}`).click();
  await page.getByRole("menuitem", { name: "Tasche löschen" }).click();
  await expect(meldung).toContainText("gelöscht");
  await expect(orte.getByRole("button", { name })).toHaveCount(0);
});
