import { test, expect } from "@playwright/test";
import { devLogin, warteAufGestreamteInhalte } from "./fixtures";
import { waehlePille } from "./helpers/verwaltung";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * DAS VORLAGENFELD IM FAHRZEUGBLATT ZEIGT DIE VERKNUEPFTE VORLAGE (DRK-310).
 *
 * ⚠️ WARUM DIESER TEST NEBEN `TemplateVerknuepfung.test.tsx` STEHT. Vitest
 * bestaetigt `textContent` — nicht, dass eine Person den Namen SIEHT. Zwei
 * Aussagen kennt nur ein echter Browser: (1) dass nach der Server Action die
 * neue Verknuepfung als Prop an der Insel ankommt und das Feld ihr folgt, und
 * (2) dass ein vorbelegtes `showSearch`-Feld den Namen wieder zeigt, wenn man
 * hinein- und ohne Wahl wieder herausklickt (antd blendet ihn beim Fokus aus).
 *
 * Der Seed liefert ein eigenes, inaktives Fahrzeug ohne Vorlage
 * (`vorlagenFixtures`). Der Test endet im Ausgangszustand.
 */
test.describe("Vorlagenfeld im Fahrzeugblatt", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  test("zeigt Leerzustand, dann die verknuepfte Vorlage, dann wieder den Leerzustand", async ({ page }) => {
    // IDA-232: die Vorlage steht im Reiter „Einstellungen".
    const pfad = "/verwaltung/fahrzeuge/e2e-vorlagen-fahrzeug?reiter=einstellungen";
    const antwort = await page.goto(lagerbuchUrl(pfad));
    expect(antwort!.status()).toBe(200);
    // Falle 22: bis der Strom eingesetzt ist, steht das Feld zweimal im DOM (eine Kopie versteckt).
    await warteAufGestreamteInhalte(page);

    const insel = page.locator("[data-rolle='template-verknuepfung']");
    const gewaehlt = insel.getByRole("group", { name: "Vorlage", exact: true }).locator("[aria-pressed='true']");
    const uebernehmen = insel.getByRole("button", { name: "Übernehmen", exact: true });
    const uebertragen = insel.getByRole("button", { name: "Erneut übertragen", exact: true });
    const aktionAntwort = () => page.waitForResponse((r) =>
      r.request().method() === "POST" && r.url().includes("e2e-vorlagen-fahrzeug"));

    await expect(gewaehlt).toHaveText("Ohne Vorlage");
    await expect(uebernehmen).toHaveCount(0);

    await waehlePille(insel, "Vorlage", "E2E Vorlagenfeld");
    const verknuepft = aktionAntwort();
    await uebernehmen.click();
    expect((await verknuepft).status()).toBe(200);
    await expect(uebertragen).toBeVisible();
    await expect(gewaehlt).toHaveText("E2E Vorlagenfeld");
    await expect(uebernehmen).toHaveCount(0);

    // Eine Wahl und zurück: nichts zu übernehmen.
    await waehlePille(insel, "Vorlage", "Ohne Vorlage");
    await expect(uebernehmen).toBeVisible();
    await waehlePille(insel, "Vorlage", "E2E Vorlagenfeld");
    await expect(uebernehmen).toHaveCount(0);

    await waehlePille(insel, "Vorlage", "Ohne Vorlage");
    const geloest = aktionAntwort();
    await uebernehmen.click();
    expect((await geloest).status()).toBe(200);
    await expect(uebertragen).toHaveCount(0);
    await expect(gewaehlt).toHaveText("Ohne Vorlage");
    await expect(uebernehmen).toHaveCount(0);
  });
});
