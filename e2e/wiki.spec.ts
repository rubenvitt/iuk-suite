import { expect, test, type Page } from "@playwright/test";
import { devLogin, E2E_PORT, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";

/**
 * MODUL WIKI im echten Browser: Bereich anlegen, Seite schreiben und lesen, bearbeiten, über die Suchpalette
 * finden und den Freigabelink im Bereich-Flyin einschalten. Die e2e-Datenbank bringt keine Wiki-Daten mit; jeder
 * Test legt seinen Bereich mit eindeutigem Namen selbst an. Am Ende: kein seitlicher Überlauf auf dem Telefon.
 */
const HOST = "wiki.localtest.me";
const url = (p: string) => `http://${HOST}:${E2E_PORT}${p}`;

async function anmelden(page: Page, wer: string): Promise<void> {
  await devLogin(page, { host: HOST, email: `${wer}-${Date.now()}@localtest.me`, groups: "wiki-admin" });
  await warteAufGestreamteInhalte(page);
}

/** Legt über die Oberfläche einen Bereich an und landet auf seiner Seite. */
async function bereichAnlegen(page: Page, name: string): Promise<void> {
  // Gibt es schon Bereiche, führt `/` in den ersten; auf dem Telefon steht der Knopf dann in der Navigation.
  const knopf = page.getByRole("button", { name: "Bereich anlegen" }).first();
  if (!(await knopf.isVisible())) await klickeWennRuhig(page.getByTestId("wiki-seiten-knopf"));
  await klickeWennRuhig(knopf);
  const dialog = page.getByRole("dialog", { name: "Bereich anlegen" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await warteAufGestreamteInhalte(page);
}

/** Schreibt eine neue Seite im gerade offenen Bereich und speichert sie. */
async function seiteSchreiben(page: Page, titel: string, inhalt: string): Promise<void> {
  await klickeWennRuhig(page.getByRole("main").getByRole("button", { name: "Neue Seite" }));
  await expect(page.getByTestId("wiki-editor")).toBeVisible();
  await page.getByLabel("Titel", { exact: true }).fill(titel);
  await page.getByLabel("Inhalt", { exact: true }).fill(inhalt);
  await page.getByTestId("wiki-speichern").click();
  // Erst wenn der Editor weg ist, ist gespeichert: im Modus „Beides“ trägt auch die Vorschau den Titel als `<h1>`.
  await expect(page.getByTestId("wiki-editor")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1, name: titel })).toBeVisible();
  await warteAufGestreamteInhalte(page);
}

test.describe("Wiki am Desktop", () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test("Seite anlegen, lesen, bearbeiten und speichern", async ({ page }) => {
    const nr = Date.now();
    await anmelden(page, "wiki-schreiben");
    await bereichAnlegen(page, `Technik ${nr}`);
    await seiteSchreiben(page, `Funkgeräte ${nr}`, "## Ausgabe\n\nGeräte gibt es im **Lager**.");

    const artikel = page.getByRole("main");
    // `##` wird `<h3>`: `#` ist `<h2>`, weil der Seitentitel das `<h1>` ist (`_lib/markdown/optionen.ts`, `ebeneVersatz`).
    await expect(artikel.getByRole("heading", { level: 3, name: "Ausgabe" })).toBeVisible();
    await expect(artikel.locator("strong", { hasText: "Lager" })).toBeVisible();

    await klickeWennRuhig(page.getByTestId("wiki-bearbeiten"));
    await expect(page.getByTestId("wiki-editor")).toBeVisible();
    await page.getByLabel("Inhalt", { exact: true }).fill("## Ausgabe\n\nGeräte gibt es im **Funkraum**.");
    await page.getByLabel("Änderungsnotiz").fill("Ort korrigiert");
    // Speichern über die Tastatur wie im Alltag.
    await page.getByLabel("Inhalt", { exact: true }).press("ControlOrMeta+s");
    await expect(page.getByTestId("wiki-editor")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1, name: `Funkgeräte ${nr}` })).toBeVisible();
    await expect(artikel.locator("strong", { hasText: "Funkraum" })).toBeVisible();
    await expect(page.getByRole("button", { name: "2 Fassungen" })).toBeVisible();

    // Der Verlauf vergleicht die beiden Fassungen.
    await klickeWennRuhig(page.getByRole("button", { name: "2 Fassungen" }));
    await expect(page.getByTestId("wiki-vergleich")).toContainText("Funkraum");
  });

  test("Suchpalette findet eine Seite über Strg+K", async ({ page }) => {
    const nr = Date.now();
    await anmelden(page, "wiki-suchen");
    await bereichAnlegen(page, `Ausbildung ${nr}`);
    await seiteSchreiben(page, `Sprechfunk ${nr}`, "Das Rufzeichen kommt zuerst, dann die Meldung.");
    await page.goto(url("/"));
    await warteAufGestreamteInhalte(page);

    await page.keyboard.press("ControlOrMeta+k");
    const suche = page.getByRole("combobox", { name: "Suchen" });
    await expect(suche).toBeFocused();
    await suche.fill(`Sprechfunk ${nr}`);
    await expect(page.getByRole("option").first()).toContainText(`Sprechfunk ${nr}`);
    await suche.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: `Sprechfunk ${nr}` })).toBeVisible();
  });

  test("Freigabelink im Bereich-Flyin einschalten", async ({ page }) => {
    const nr = Date.now();
    await anmelden(page, "wiki-freigabe");
    const name = `Lage ${nr}`;
    await bereichAnlegen(page, name);

    await klickeWennRuhig(page.getByRole("main").getByRole("button", { name: "Freigabelink", exact: true }));
    const flyin = page.getByTestId("wiki-bereich-flyin");
    await expect(flyin).toBeVisible();
    const schalter = flyin.getByRole("switch", { name: "Lesen ohne Anmeldung" });
    await expect(schalter).not.toBeChecked();
    await schalter.click();
    await expect(schalter).toBeChecked();
    await expect(flyin.getByTestId("wiki-freigabe-link")).toContainText("/o/");
    await expect(flyin.getByTestId("wiki-freigabe-aufrufe")).toHaveText("0");

    const eintrag = page.locator(`[data-testid="wiki-bereich"]`, { hasText: name });
    await expect(eintrag.getByTestId("wiki-freigabe-aktiv")).toBeVisible();

    await schalter.click();
    await expect(schalter).not.toBeChecked();
    await expect(eintrag.getByTestId("wiki-freigabe-aktiv")).toHaveCount(0);
  });
});

for (const breite of [320, 390] as const) {
  test(`Wiki bei ${breite}px ohne seitlichen Überlauf`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 800 });
    const nr = Date.now();
    await anmelden(page, `wiki-schmal-${breite}`);
    await bereichAnlegen(page, `Verpflegung und Unterkunft ${nr}`);
    await seiteSchreiben(page, `Ein recht langer Seitentitel mit Zusammensetzungen wie Feldkochherdbetriebsanleitung ${nr}`,
      "| Spalte | Wert |\n|---|---|\n| Feldkochherd | 1 |\n\n```\neine sehr lange Zeile im Codeblock, die nicht umbrechen darf, aber auch nicht die Seite breiter machen darf\n```");
    const pruefe = async (wo: string) => {
      const m = await page.evaluate(() => ({ vw: document.documentElement.clientWidth, dok: document.documentElement.scrollWidth }));
      expect(m.dok, `${wo}: ${m.dok}px bei ${m.vw}px`).toBeLessThanOrEqual(m.vw);
    };
    await pruefe("Leseansicht");
    await klickeWennRuhig(page.getByTestId("wiki-bearbeiten"));
    await expect(page.getByTestId("wiki-editor")).toBeVisible();
    await pruefe("Editor");
    await page.goto(url("/"));
    await warteAufGestreamteInhalte(page);
    await klickeWennRuhig(page.getByTestId("wiki-seiten-knopf"));
    await expect(page.getByTestId("wiki-suche").last()).toBeVisible();
    await pruefe("Navigation");
  });
}
