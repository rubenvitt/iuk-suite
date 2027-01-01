import { expect, test, type Page } from "@playwright/test";
import { devLogin, klickeWennRuhig } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";
import { aktionsAntwort, weitereAktion, zeileMit } from "./helpers/verwaltung";

/**
 * DRK-294 — ausgeblendete Kategorien bleiben am Konto.
 *
 * Dass die gespeicherte Auswahl nach einem Neuladen über die Server Component wieder in der Liste
 * ankommt, sieht nur ein echter Abruf; der Filter selbst steht in `ArtikelListe.test.tsx`.
 *
 * Der Artikel `e2e-kategorie-artikel` gehört allein diesem Spec (`kategorieFixtures` im Seed).
 */
const ARTIKEL = "E2E Kategorie Funkkabel";
const KATEGORIE = "E2E Technik";

async function speichernUndPruefen(page: Page, handlung: () => Promise<void>): Promise<void> {
  const antwort = aktionsAntwort(page);
  await handlung();
  expect((await antwort).status()).toBe(200);
}

async function artikelseiteOeffnen(page: Page): Promise<void> {
  await page.goto(lagerbuchUrl("/verwaltung/artikel"));
  await page.waitForLoadState("networkidle");
}

test.describe("lagerbuch — Kategorien ausblenden (DRK-294)", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
  });

  test("die Auswahl bleibt nach dem Neuladen am Konto und lässt sich zurücknehmen", async ({ page }) => {
    await artikelseiteOeffnen(page);
    const zeile = zeileMit(page, ARTIKEL);
    const zeigen = page.getByTestId("kategorien-hinweis").getByRole("button");

    // Der Rest eines abgebrochenen Versuchs überlebt genau das, was dieser Test prüft.
    if (await zeigen.isVisible()) await speichernUndPruefen(page, () => klickeWennRuhig(zeigen));
    await expect(zeile).toHaveCount(1);

    await weitereAktion(page, "Kategorien ausblenden");
    const blatt = page.getByRole("dialog", { name: "Kategorien zeigen" });
    const haken = blatt.getByRole("checkbox", { name: KATEGORIE });
    await expect(haken).toBeChecked();
    await speichernUndPruefen(page, () => klickeWennRuhig(haken));
    await expect(haken).not.toBeChecked();
    await expect(zeile).toHaveCount(0);

    await artikelseiteOeffnen(page);
    await expect(zeigen).toHaveText("1 ausgeblendete zeigen");
    await expect(zeile).toHaveCount(0);

    await speichernUndPruefen(page, () => klickeWennRuhig(zeigen));
    await expect(zeile).toHaveCount(1);

    await artikelseiteOeffnen(page);
    await expect(zeile).toHaveCount(1);
    await expect(zeigen).toHaveCount(0);
  });
});
