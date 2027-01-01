import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { blattZellen } from "../src/core/export/test-mappe";
import { devLogin } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";
import { weitereAktion, zeilen } from "./helpers/verwaltung";

/**
 * DIE EXCEL-LISTE DES BESTANDS (Spec §9.4, §9.6, §12.5).
 *
 * Nur im Browser sichtbar: die Bibliothek lädt erst beim Tipp nach, und es kommt wirklich eine
 * `.xlsx` mit genau den gezeigten Artikeln an. Vom Dateinamen wird die FORM geprüft; der Wert
 * entsteht aus der Zeit des Browsers und steht in `_lib/bestandExport.test.ts`.
 */
async function artikelseite(page: Page): Promise<void> {
  const antwort = await page.goto(lagerbuchUrl("/verwaltung/artikel"));
  expect(antwort?.status()).toBe(200);
  // Ohne Hydration träfe der Tipp einen Knopf ohne Handler.
  await page.waitForLoadState("networkidle");
}

async function lade(page: Page): Promise<Buffer> {
  const kommt = page.waitForEvent("download");
  await weitereAktion(page, "Excel-Liste");
  const download = await kommt;
  expect(download.suggestedFilename()).toMatch(/^bestand-\d{4}-\d{2}-\d{2}\.xlsx$/);
  return readFileSync((await download.path())!);
}

test.describe("Excel-Liste des Bestands", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
  });

  test("liefert eine echte .xlsx mit allen gezeigten Artikeln", async ({ page }) => {
    await artikelseite(page);
    const anzahl = await zeilen(page).count();
    expect(anzahl).toBeGreaterThan(2);
    const datei = await lade(page);
    expect(datei.subarray(0, 2).toString("latin1")).toBe("PK");
    expect(blattZellen(datei), "Kopfzeile und je Artikel eine Zeile").toHaveLength(anzahl + 1);
  });

  test("enthält nach einer Suche genau die Treffer", async ({ page }) => {
    await artikelseite(page);
    await page.getByRole("searchbox").fill("Pflaster");
    await expect(zeilen(page)).toHaveCount(1);
    const blatt = blattZellen(await lade(page));
    expect(blatt).toHaveLength(2);
    expect(JSON.stringify(blatt[1])).toContain("E2E Geräte Pflaster");
  });

  test("ohne Treffer gibt es nichts zu laden", async ({ page }) => {
    await artikelseite(page);
    await page.getByRole("searchbox").fill("gibtesnicht-zzz");
    await expect(page.getByText("Kein Treffer", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Weitere Aktionen" }).click();
    await expect(page.getByRole("menuitem", { name: "Excel-Liste" })).toHaveAttribute("aria-disabled", "true");
  });
});
