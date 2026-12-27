import { expect, test } from "@playwright/test";
import { devLogin, warteAufGestreamteInhalte } from "./fixtures";
import {
  E2E_FAHRZEUG_ID, E2E_FAHRZEUG_NAME, LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl,
} from "./helpers/lagerbuch";

/**
 * IDA-485 — „Zählung erfassen" im echten Browser: Server Component mit Client-Insel (Fallen 1, 6,
 * 7, 9 ergäben einen HTTP 500, den Vitest nicht sieht), das Tippen in antds AutoComplete mit
 * Pfeil und Enter, und kein seitliches Scrollen am Telefon.
 *
 * ⚠️ ES WIRD NICHT GESPEICHERT: alle Specs teilen eine Datenbank, und ein geändertes Soll am
 * `E2E RTW` träfe den Check-Spec. Das Speichern prüfen `_actions/zaehlzettel.test.ts` und
 * `ZaehlzettelErfassung.test.tsx`.
 */
test.describe("lagerbuch — Zählung erfassen (IDA-485)", () => {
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
      const antwort = await page.goto(lagerbuchUrl(`/verwaltung/zaehlung?einheit=${E2E_FAHRZEUG_ID}`));
      expect(antwort?.status()).toBe(200);
      await warteAufGestreamteInhalte(page);
      await expect(page.getByRole("heading", { name: "Zählung erfassen", level: 1 })).toBeVisible();
      await expect(page.getByRole("heading", { name: E2E_FAHRZEUG_NAME, level: 2 })).toBeVisible();

      const masse = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(masse.scroll, "kein seitliches Scrollen").toBe(masse.client);
    });
  }

  test("abtippen mit Tastatur, Abweichung im Klartext, Rückfrage vor dem Speichern", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(lagerbuchUrl(`/verwaltung/zaehlung?einheit=${E2E_FAHRZEUG_ID}`));
    await warteAufGestreamteInhalte(page);

    const artikel = page.getByRole("combobox", { name: "Artikel" });
    await artikel.click();
    await artikel.pressSequentially("e2e check komp");
    // antd führt die Vorschläge doppelt: unsichtbar für Vorleser (`role="option"`) und sichtbar.
    const vorschlag = (text: RegExp) => page.locator(".ant-select-item-option", { hasText: text });
    await expect(vorschlag(/E2E Check Kompressen/).first()).toBeVisible();
    await artikel.press("Enter");
    const anzahl = page.getByLabel("Anzahl", { exact: true });
    await expect(anzahl).toBeFocused();
    await anzahl.fill("5");
    await anzahl.press("Enter");
    await expect(artikel).toBeFocused();

    // Ein Wort, das es nicht gibt, kommt als neu auf den Zettel.
    await artikel.pressSequentially("Zzyzx Testpflaster");
    await vorschlag(/ist neu/).click();
    await anzahl.fill("2");
    await anzahl.press("Enter");

    const vergleich = page.getByRole("region", { name: "Vergleich mit dem Lagerbuch" });
    await expect(vergleich.getByText("Andere Anzahl als im Lagerbuch")).toBeVisible();
    await expect(vergleich.getByText("Nicht im Artikelstamm")).toBeVisible();

    await vergleich.getByRole("button", { name: "Soll auf 5 ändern" }).click();
    await vergleich.getByRole("button", { name: "1 Änderung speichern" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Soll von E2E Check Kompressen steril 10x10cm auf 5 ändern (bisher 3)");
    await dialog.getByRole("button", { name: "Abbrechen" }).click();

    // Neu geladen ist das Abgetippte noch da.
    await page.reload();
    await warteAufGestreamteInhalte(page);
    await expect(page.getByText("2 Zeilen")).toBeVisible();
  });
});
