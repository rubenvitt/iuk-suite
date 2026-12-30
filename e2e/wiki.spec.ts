import { expect, test, type Page } from "@playwright/test";
import { devLogin, E2E_PORT, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import { WIKI_E2E_GRUPPE } from "./helpers/wiki";

/**
 * MODUL WIKI im echten Browser: Bereich anlegen, Seite schreiben und lesen, bearbeiten, über die Suchpalette
 * finden, den Freigabelink im Bereich-Flyin einschalten und über eine Wiki-Gruppe Schreibrecht vergeben (WIKI-3).
 * Jeder Test legt seinen Bereich mit eindeutigem Namen selbst an (`e2e/seed-wiki.ts` bringt nur die Bereiche der
 * Leseansicht und der API mit). Am Ende: kein seitlicher Überlauf auf dem Telefon, auch in Bereichen und Gruppen.
 */
const HOST = "wiki.localtest.me";
const url = (p: string) => `http://${HOST}:${E2E_PORT}${p}`;

/**
 * Immer dieselbe Person: in der e2e heißen alle „Dev User“, und die Personensuche der Gruppen rendert nur die ersten
 * Treffer. Eine neue Person je Test schob die gesuchte dort aus dem Bild.
 */
async function anmelden(page: Page): Promise<void> {
  await devLogin(page, { host: HOST, email: "wiki-verwaltung@localtest.me", groups: "wiki-admin" });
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
    await anmelden(page);
    await bereichAnlegen(page, `Technik ${nr}`);
    await seiteSchreiben(page, `Funkgeräte ${nr}`, "## Ausgabe\n\nGeräte gibt es im **Lager**.");

    const artikel = page.getByRole("main");
    // Die erste benutzte Ebene ist `<h2>`, auch wenn sie im Text `##` ist: der Seitentitel ist das `<h1>`.
    await expect(artikel.getByRole("heading", { level: 2, name: "Ausgabe" })).toBeVisible();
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

  // IDA-521: die gemeinsame Meldung hängt am Wurzel-Layout und übersteht den Wechsel auf die Bereichsseite.
  test("Papierkorb: „Rückgängig“ steht nach dem Seitenwechsel noch da und holt die Seite zurück", async ({ page }) => {
    const nr = Date.now();
    await anmelden(page);
    await bereichAnlegen(page, `Korb ${nr}`);
    await seiteSchreiben(page, `Weg damit ${nr}`, "Inhalt");
    await klickeWennRuhig(page.getByRole("button", { name: `Aktionen für Weg damit ${nr}` }));
    await klickeWennRuhig(page.getByRole("menuitem", { name: "In den Papierkorb" }));
    await expect(page.getByRole("heading", { level: 1, name: `Korb ${nr}` })).toBeVisible();
    const meldung = page.locator('[data-rolle="rueckgaengig"]');
    await expect(meldung).toContainText("Im Papierkorb.");
    await klickeWennRuhig(meldung.getByRole("button", { name: "Rückgängig" }));
    await expect(page.getByRole("heading", { level: 1, name: `Weg damit ${nr}` })).toBeVisible();
    await expect(meldung).toHaveCount(0);
  });

  test("Suchpalette findet eine Seite über Strg+K", async ({ page }) => {
    const nr = Date.now();
    await anmelden(page);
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
    await anmelden(page);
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

  test("PDF durch eine neue Version ersetzen, die öffentliche Adresse bleibt", async ({ page, playwright }) => {
    const nr = Date.now();
    await anmelden(page);
    const name = `Ordnung ${nr}`;
    await bereichAnlegen(page, name);
    await klickeWennRuhig(page.getByRole("main").getByRole("button", { name: "Freigabelink", exact: true }));
    const flyin = page.getByTestId("wiki-bereich-flyin");
    await flyin.getByRole("switch", { name: "Lesen ohne Anmeldung" }).click();
    const link = flyin.getByTestId("wiki-freigabe-link");
    await expect(link).toContainText("/o/");
    const token = /\/o\/([^/\s]+)/.exec((await link.textContent())!)![1];
    await flyin.getByRole("button", { name: /Close|Schließen/ }).first().click();
    await expect(flyin).toBeHidden();
    await seiteSchreiben(page, `Wahlordnung ${nr}`, "Aktuelle Fassung unten.");

    const pdf = (t: string) => ({ name: `ordnung-${t}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% ${t}\n%%EOF`) });
    await klickeWennRuhig(page.getByTestId("wiki-bearbeiten"));
    await expect(page.getByTestId("wiki-editor")).toBeVisible();
    await page.getByTestId("wiki-editor").locator('input[type="file"]').setInputFiles(pdf("alt"));
    await expect(page.getByLabel("Inhalt", { exact: true })).toHaveValue(/ordnung-alt\.pdf\]\(\/dateien\//);
    const id = /\/dateien\/([0-9a-f-]{36})/.exec(await page.getByLabel("Inhalt", { exact: true }).inputValue())![1];
    await page.getByLabel("Inhalt", { exact: true }).press("ControlOrMeta+s");
    await expect(page.getByTestId("wiki-editor")).toHaveCount(0, { timeout: 15_000 });
    await warteAufGestreamteInhalte(page);

    const adresse = url(`/o/${token}/dateien/${id}`);
    const fremd = await playwright.request.newContext(); // ohne Anmeldung
    const vorher = await fremd.get(adresse);
    expect(vorher.status()).toBe(200);
    expect(await vorher.text()).toContain("% alt");

    const zeile = page.getByTestId("wiki-datei");
    await expect(zeile).toContainText("ordnung-alt.pdf");
    await expect(zeile.getByRole("button", { name: /Öffentliche Adresse/ })).toBeVisible();
    const waehler = page.waitForEvent("filechooser");
    await klickeWennRuhig(zeile.getByRole("button", { name: /neue Version/ }));
    const antwort = page.waitForResponse((r) => r.request().method() === "PUT" && r.url().endsWith(`/dateien/${id}`));
    await (await waehler).setFiles(pdf("neu"));
    expect((await antwort).status()).toBe(200);
    await expect(zeile).toContainText("ordnung-neu.pdf");
    expect(await (await fremd.get(adresse)).text()).toContain("% neu");
    await fremd.dispose();

    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
    if (process.env.WIKI_BILD) await page.screenshot({ path: process.env.WIKI_BILD });
  });

  test("neue Seite mit Bild und Link auf eine Seite; neue Adresse des Bereichs; Datei und Papierkorb löschen (IDA-489)", async ({ page }) => {
    test.setTimeout(120_000);
    const nr = Date.now();
    await anmelden(page);
    const bereich = `Folge ${nr}`;
    await bereichAnlegen(page, bereich);
    await seiteSchreiben(page, `Akkus ${nr}`, "Nach dem Dienst laden.");
    await page.getByRole("main").getByRole("link", { name: bereich }).click();
    await expect(page.getByRole("heading", { level: 1, name: bereich })).toBeVisible();
    await warteAufGestreamteInhalte(page);

    await klickeWennRuhig(page.getByRole("main").getByRole("button", { name: "Neue Seite" }));
    const editor = page.getByTestId("wiki-editor");
    await page.getByLabel("Titel", { exact: true }).fill(`Lageplan ${nr}`);
    const inhalt = page.getByLabel("Inhalt", { exact: true });
    await inhalt.fill("## Eins\n\n## Zwei\n\n");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const pdf = Buffer.from("%PDF-1.4\n% plan\n%%EOF");
    await editor.locator('input[type="file"]').setInputFiles([{ name: "plan.png", mimeType: "image/png", buffer: png }, { name: "liste.pdf", mimeType: "application/pdf", buffer: pdf }]);
    // Die Vorschau zeigt das Bild, bevor es die Seite gibt.
    await expect.poll(() => editor.getByRole("img", { name: "plan.png" }).evaluate((b: HTMLImageElement) => b.naturalWidth)).toBe(1);
    await editor.getByRole("button", { name: "Seite verlinken" }).click();
    await page.getByRole("dialog", { name: "Seite verlinken" }).getByRole("combobox").fill(`Akkus ${nr}`);
    await page.keyboard.press("Enter");
    await expect(inhalt).toHaveValue(new RegExp(`\\[\\[Akkus ${nr}\\]\\]`));
    await expect(inhalt).toBeFocused();
    await page.getByTestId("wiki-speichern").click();
    await expect(editor).toHaveCount(0, { timeout: 20_000 });
    await warteAufGestreamteInhalte(page);
    const artikel = page.getByTestId("wiki-artikel");
    await expect.poll(() => artikel.getByRole("img", { name: "plan.png" }).evaluate((b: HTMLImageElement) => b.naturalWidth)).toBe(1);
    await expect(artikel.getByRole("link", { name: `Akkus ${nr}` })).toHaveAttribute("href", new RegExp(`/akkus-${nr}$`));
    await expect(page.getByTestId("wiki-datei")).toHaveCount(2);

    // Das Inhaltsverzeichnis: schmal eingeklappt über dem Text, breit daneben; nie beides.
    await expect(page.getByText("Auf dieser Seite").filter({ visible: true })).toHaveCount(1);
    await page.setViewportSize({ width: 1700, height: 860 });
    await expect(page.getByRole("navigation", { name: "Auf dieser Seite" }).getByRole("link", { name: "Zwei" })).toBeVisible();
    await expect(page.getByText("Auf dieser Seite").filter({ visible: true })).toHaveCount(1);
    await page.setViewportSize({ width: 1280, height: 860 });

    const seite = page.url();
    const zeile = page.getByTestId("wiki-datei").filter({ hasText: "liste.pdf" });
    await klickeWennRuhig(zeile.getByRole("button", { name: "liste.pdf löschen" }));
    await expect(page.getByText("Die Datei steht noch im Text der Seite.")).toBeVisible();
    await page.getByRole("button", { name: "Löschen", exact: true }).click();
    await expect(page.getByTestId("wiki-datei")).toHaveCount(1);

    // Neue Adresse: die alte leitet um.
    await page.goto(url("/bereiche"));
    await warteAufGestreamteInhalte(page);
    await klickeWennRuhig(page.getByRole("button", { name: `Aktionen für ${bereich}` }));
    await klickeWennRuhig(page.getByRole("menuitem", { name: "Umbenennen" }));
    const dialog = page.getByRole("dialog", { name: "Bereich umbenennen" });
    await dialog.getByLabel("Adresse").fill(`Übung ${nr}`);
    await dialog.getByRole("button", { name: "Speichern" }).click();
    await expect(dialog).toBeHidden();
    await page.goto(seite);
    await page.waitForURL(url(`/b/uebung-${nr}/lageplan-${nr}`));
    await warteAufGestreamteInhalte(page);

    await klickeWennRuhig(page.getByRole("button", { name: `Aktionen für Lageplan ${nr}` }));
    await klickeWennRuhig(page.getByRole("menuitem", { name: "In den Papierkorb" }));
    await expect(page.getByRole("heading", { level: 1, name: bereich })).toBeVisible();
    await page.goto(url("/papierkorb"));
    await warteAufGestreamteInhalte(page);
    const weg = page.getByTestId("wiki-papierkorb-zeile").filter({ hasText: `Lageplan ${nr}` });
    await klickeWennRuhig(weg.getByRole("button", { name: `Aktionen für Lageplan ${nr}` }));
    await klickeWennRuhig(page.getByRole("menuitem", { name: "Endgültig löschen" }));
    await klickeWennRuhig(page.getByRole("dialog").getByRole("button", { name: "Endgültig löschen" }));
    await expect(weg).toHaveCount(0);
  });

  test("Gruppe anlegen, Person aufnehmen und ihr im Bereich das Schreiben geben (WIKI-3)", async ({ page, browser }) => {
    test.setTimeout(120_000);
    const nr = Date.now();
    const email = `wiki-gruppe-${nr}@localtest.me`;
    // Die künftige Redakteurin öffnet das Wiki einmal; danach kennt es sie (`personen`).
    const nutzerKontext = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const nutzer = await nutzerKontext.newPage();
    await devLogin(nutzer, { host: HOST, email, groups: "wiki-nutzer" });
    await warteAufGestreamteInhalte(nutzer);

    await anmelden(page);
    const bereich = `Redaktion ${nr}`;
    await bereichAnlegen(page, bereich);
    const bereichUrl = page.url();

    await page.goto(url("/gruppen"));
    await warteAufGestreamteInhalte(page);
    await expect(page.getByRole("heading", { level: 1, name: "Gruppen" })).toBeVisible();
    await klickeWennRuhig(page.getByRole("button", { name: "Gruppe anlegen" }));
    const gruppe = `Redakteure ${nr}`;
    await page.getByRole("dialog", { name: "Gruppe anlegen" }).getByLabel("Name").fill(gruppe);
    await page.getByRole("dialog", { name: "Gruppe anlegen" }).getByRole("button", { name: "Anlegen" }).click();
    const dialog = page.getByRole("dialog", { name: "Gruppe bearbeiten" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Mitglieder").fill("Dev");
    await klickeWennRuhig(page.locator(`[data-vorschlag="dev:${email}"]`));
    await expect(dialog.getByTestId("wiki-mitglied")).toHaveCount(1);
    await dialog.locator("button", { hasText: "Schließen" }).click();
    await expect(page.getByTestId("wiki-gruppe-zeile").filter({ hasText: gruppe })).toContainText("1 Mitglied");

    // Ein neuer Bereich ist geschlossen: ohne Gruppe sieht sie ihn nicht.
    await nutzer.goto(bereichUrl);
    await warteAufGestreamteInhalte(nutzer);
    await expect(nutzer.getByRole("heading", { level: 1, name: bereich })).toHaveCount(0);

    await page.goto(bereichUrl);
    await warteAufGestreamteInhalte(page);
    await klickeWennRuhig(page.getByRole("main").getByRole("button", { name: "Zugriff", exact: true }));
    const flyin = page.getByTestId("wiki-bereich-flyin");
    await expect(flyin).toBeVisible();
    async function waehle(feld: "Lesen" | "Schreiben", name: string): Promise<void> {
      await flyin.getByRole("combobox", { name: feld, exact: true }).click();
      await page.keyboard.type(name);
      const speichern = page.waitForResponse((r) => r.request().method() === "POST" && r.url().startsWith(url("/")));
      await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: name }).click();
      expect((await speichern).ok()).toBe(true);
      await flyin.getByRole("tab", { name: "Zugriff" }).click(); // schließt die offene Auswahl, sie verdeckt das nächste Feld
      await expect(page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)")).toHaveCount(0);
    }
    // Erst lesend eine Gruppe, dann schreibend eine andere: beide bleiben stehen.
    await waehle("Lesen", WIKI_E2E_GRUPPE.name);
    await waehle("Schreiben", gruppe);
    await expect(flyin).toContainText(WIKI_E2E_GRUPPE.name);

    await page.goto(url("/bereiche"));
    await warteAufGestreamteInhalte(page);
    await expect(page.getByTestId("wiki-bereich-zeile").filter({ hasText: bereich })).toContainText(`Schreiben: ${gruppe}`);
    await expect(page.getByTestId("wiki-bereich-zeile").filter({ hasText: bereich })).toContainText(`Lesen: ${WIKI_E2E_GRUPPE.name}`);
    await page.goto(url("/gruppen"));
    await warteAufGestreamteInhalte(page);
    await expect(page.getByTestId("wiki-gruppe-zeile").filter({ hasText: gruppe })).toContainText("in 1 Bereich");

    // Jetzt darf sie schreiben — ohne neue Anmeldung, die Mitgliedschaft steht in der Datenbank.
    await nutzer.reload();
    await warteAufGestreamteInhalte(nutzer);
    await expect(nutzer.getByRole("main").getByRole("button", { name: "Neue Seite" })).toBeVisible();
    await nutzerKontext.close();
  });
});

for (const breite of [320, 390] as const) {
  test(`Wiki bei ${breite}px ohne seitlichen Überlauf`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 800 });
    const nr = Date.now();
    await anmelden(page);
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
    // Die Werkzeugleiste bleibt eine Zeile, der Wechsel zur Vorschau immer erreichbar.
    const leiste = page.getByRole("toolbar", { name: "Formatieren" });
    expect((await leiste.boundingBox())!.height).toBeLessThan(56);
    await page.getByRole("button", { name: "Vorschau zeigen" }).click();
    await expect(page.getByLabel("Inhalt", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Text schreiben" }).click();
    await expect(page.getByLabel("Inhalt", { exact: true })).toBeVisible();
    await page.goto(url("/"));
    await warteAufGestreamteInhalte(page);
    await klickeWennRuhig(page.getByTestId("wiki-seiten-knopf"));
    await expect(page.getByTestId("wiki-suche").last()).toBeVisible();
    await pruefe("Navigation");
    // Verwaltung: die Gruppe aus `e2e/seed-wiki.ts` hat ein Mitglied mit langem Namen.
    for (const pfad of ["/bereiche", "/gruppen"]) {
      await page.goto(url(pfad));
      await warteAufGestreamteInhalte(page);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await pruefe(pfad);
    }
    await klickeWennRuhig(page.getByRole("button", { name: "Aktionen für e2e Redaktion" }));
    await klickeWennRuhig(page.getByRole("menuitem", { name: "Bearbeiten" }));
    await expect(page.getByRole("dialog", { name: "Gruppe bearbeiten" })).toBeVisible();
    await pruefe("Gruppe bearbeiten");
  });
}
