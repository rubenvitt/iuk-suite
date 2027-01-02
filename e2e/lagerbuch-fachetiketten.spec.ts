import { expect, test, type Download } from "@playwright/test";
import { devLogin, warteAufGestreamteInhalte } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";
import sharp from "sharp";
import { FACH_PNG_HOEHE, PNG_BREITE } from "@/app/m/lagerbuch/verwaltung/(druck)/etikettPng";

test("Fachetiketten: vom Fahrzeug zu einem Etikett je Fach, nur mit dem Namen", async ({ page }) => {
  await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
  await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge/e2e-taschen-fahrzeug"));
  await warteAufGestreamteInhalte(page);
  await expect(async () => {
    await page.getByRole("button", { name: "Weitere Aktionen" }).click();
    await page.getByRole("link", { name: "Fachetiketten drucken" }).click({ timeout: 2_000 });
  }).toPass();
  await page.waitForURL((u) => u.pathname === "/verwaltung/fachetiketten");
  await page.waitForLoadState("networkidle");

  const etiketten = page.locator("[data-etikett]");
  const namen = await etiketten.allTextContents();
  expect(namen).toEqual(expect.arrayContaining(["Schrank links", "Rucksack – Deckelfach"]));
  await expect(etiketten.locator("img")).toHaveCount(namen.length);
  await etiketten.first().locator("input").uncheck();

  const dateien: Download[] = [];
  page.on("download", (d) => dateien.push(d));
  await page.getByRole("button", { name: `Als PNG speichern (${namen.length - 1})` }).click();
  await expect.poll(() => dateien.map((d) => d.suggestedFilename())).toEqual(namen.slice(1).map((n) => `Fach ${n}.png`));
  for (const datei of dateien) {
    const bild = sharp(await datei.path());
    expect(await bild.metadata()).toMatchObject({ width: PNG_BREITE, height: FACH_PNG_HOEHE, density: 300 });
    // Der Rand ist weiß: kein Name läuft aus dem Etikett. Und irgendwo steht einer.
    const punkte = await bild.extractChannel(0).raw().toBuffer();
    const schwarz = [...punkte.keys()].filter((k) => punkte[k] === 0).map((k) => k % PNG_BREITE);
    expect(schwarz.length).toBeGreaterThan(1000);
    expect(schwarz.every((x) => x >= 8 && x < PNG_BREITE - 8)).toBe(true);
  }
});

test("Fachetiketten: eine unbekannte Einheit nennt den Weg zurück", async ({ page }) => {
  await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
  await page.goto(lagerbuchUrl("/verwaltung/fachetiketten?fz=gibtsnicht"));
  await expect(page.getByRole("link", { name: "Zurück zu Fahrzeugen und Taschen" })).toBeVisible();
});
