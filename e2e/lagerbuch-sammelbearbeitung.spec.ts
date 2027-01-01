import { expect, test, type Page } from "@playwright/test";
import { devLogin, klickeWennRuhig } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";
import { aktionsAntwort, meldung, weitereAktion, zeileMit } from "./helpers/verwaltung";

/**
 * DRK-293 — mehrere Artikel gemeinsam ändern.
 *
 * Die ganze Kette im echten Browser: Haken, Schublade, Server Action, und danach die Server
 * Component, die die Liste neu rechnet.
 *
 * Der Test schiebt zwischen zwei Werten hin und her: ein fester Zielwert wäre beim zweiten Anlauf
 * (`retries`) schon da, und der Knopf bliebe zu Recht gesperrt. Die beiden Artikel gehören allein
 * diesem Spec (`sammelFixtures` im Seed).
 */
const ERSTER = "E2E Sammel Kompresse";
const ZWEITER = "E2E Sammel Dreiecktuch";
const EINS = "E2E Sammel Eins";
const ZWEI = "E2E Sammel Zwei";

/** Beide Artikel sind außer Dienst und stehen nicht unter ihrer Kategorie; die Suche findet sie aber darüber. */
async function habenKategorie(page: Page, kategorie: string): Promise<boolean> {
  const suche = page.getByRole("searchbox");
  await suche.fill(kategorie);
  const treffer = zeileMit(page, "E2E Sammel");
  const leer = page.getByText("Kein Treffer", { exact: true });
  await expect(treffer.first().or(leer)).toBeVisible();
  const anzahl = await treffer.count();
  await suche.fill("E2E Sammel");
  await expect(treffer).toHaveCount(2);
  return anzahl === 2;
}

async function artikelseiteOeffnen(page: Page): Promise<void> {
  await page.goto(lagerbuchUrl("/verwaltung/artikel"));
  await page.waitForLoadState("networkidle");
  await page.getByRole("searchbox").fill("E2E Sammel");
  await expect(zeileMit(page, "E2E Sammel")).toHaveCount(2);
}

test.describe("lagerbuch — mehrere Artikel gemeinsam ändern (DRK-293)", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
  });

  test("legt eine Kategorie auf zwei ausgewählte Artikel und zeigt sie vorher an", async ({ page }) => {
    await artikelseiteOeffnen(page);
    const ziel = await habenKategorie(page, EINS) ? ZWEI : EINS;

    await weitereAktion(page, "Mehrere ändern");
    await klickeWennRuhig(page.getByRole("checkbox", { name: ERSTER }));
    await klickeWennRuhig(page.getByRole("checkbox", { name: ZWEITER }));
    await klickeWennRuhig(page.getByRole("button", { name: "2 Artikel ändern" }));

    const schublade = page.getByRole("dialog").filter({ hasText: "2 Artikel bearbeiten" });
    await expect(schublade).toBeVisible();
    await expect(schublade).toContainText(ERSTER);
    await expect(schublade).toContainText(ZWEITER);

    await schublade.getByRole("checkbox", { name: "Kategorie" }).check();
    await schublade.getByRole("combobox", { name: "Kategorie für alle ausgewählten Artikel" }).fill(ziel);
    await expect(page.getByTestId("sammel-zusammenfassung")).toContainText("2 von 2 Artikeln ändern sich");

    const antwort = aktionsAntwort(page);
    await klickeWennRuhig(page.getByTestId("sammel-speichern"));
    expect((await antwort).status()).toBe(200);
    await expect(schublade).toHaveCount(0);
    await expect(meldung(page)).toContainText("2 Artikel geändert");

    // Der Beweis liegt auf dem Server: neu laden.
    await artikelseiteOeffnen(page);
    expect(await habenKategorie(page, ziel)).toBe(true);
  });
});
