import { expect, test, type Page } from "@playwright/test";
import { devLogin, E2E_PORT, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";

/**
 * Modul fahrzeuge (IDA-255): anlegen, Feldfehler bei doppeltem Funkkenner, außer Dienst stellen, Rechte.
 * Der Funkkenner trägt einen Zufallsteil, damit Wiederholungen gegen dieselbe Datenbank durchlaufen.
 *
 * Greifer: Kartentabelle rendert Tabelle UND Karten (Falle 14) — Zeilen über die benannte Tabelle und
 * `[data-row-key]`.
 */
const HOST = "fahrzeuge.localtest.me";
const url = (p: string) => `http://${HOST}:${E2E_PORT}${p}`;

async function oeffne(page: Page): Promise<void> {
  await page.goto(url("/"));
  await page.waitForLoadState("networkidle");
  await warteAufGestreamteInhalte(page);
}

test("anlegen, doppelten Funkkenner abweisen, außer Dienst stellen", async ({ page }) => {
  const kenner = `99-${Date.now() % 100_000}-1`;
  await devLogin(page, { host: HOST, groups: "fahrzeuge-admin", callbackPath: "/" });
  await oeffne(page);

  const anlegen = async () => {
    await klickeWennRuhig(page.getByRole("button", { name: "Fahrzeug anlegen" }));
    const schublade = page.getByRole("dialog");
    await schublade.getByLabel("Typ").fill("RTW");
    await schublade.getByLabel("Funkrufname").fill(`Rotkreuz Test ${kenner}`);
    await schublade.getByLabel("Funkkenner").fill(kenner);
    await schublade.getByLabel("Standort").fill("Teststadt");
    await schublade.getByRole("button", { name: "Speichern" }).click();
    return schublade;
  };

  await expect(await anlegen()).toBeHidden();
  const tabelle = page.getByRole("table", { name: "Fahrzeuge" });
  const zeile = tabelle.locator("[data-row-key]").filter({ hasText: kenner });
  await expect(zeile).toHaveCount(1);
  await expect(zeile).toContainText("im Dienst");

  const zweite = await anlegen();
  await expect(zweite.getByText("Diesen Funkkenner hat schon ein anderes Fahrzeug.").first()).toBeVisible();
  await zweite.getByRole("button", { name: "Abbrechen" }).click();

  // Seit IDA-393 liegen Bearbeiten und Statuswechsel im Zeilenmenü.
  const menue = zeile.getByRole("button", { name: `Aktionen für Rotkreuz Test ${kenner}` });
  await klickeWennRuhig(menue);
  await klickeWennRuhig(page.getByRole("menuitem", { name: "Außer Dienst stellen" }));
  await expect(zeile).toContainText("außer Dienst");
  await expect(zeile.getByRole("button", { name: `Aktionen für Rotkreuz Test ${kenner}` })).toBeVisible();

  // IDA-384: eine Meldung nennt die Folge in den anderen Apps und holt es mit „Rückgängig“ zurück.
  const meldung = page.locator('[data-rolle="rueckgaengig"]');
  await expect(meldung).toContainText(`Rotkreuz Test ${kenner} ist außer Dienst.`);
  await expect(meldung).toContainText("beim nächsten Abgleich");
  await meldung.getByRole("button", { name: "Rückgängig" }).click();
  await expect(zeile).toContainText("im Dienst");
  await klickeWennRuhig(menue);
  await expect(page.getByRole("menuitem", { name: "Außer Dienst stellen" })).toBeVisible();
});

test("ohne Admin-Gruppe nur Einsatzbereitschaft und Werkstatt, ohne Gruppe 403", async ({ page, browser }) => {
  await devLogin(page, { host: HOST, groups: "fahrzeuge-nutzer", callbackPath: "/" });
  await oeffne(page);
  await expect(page.getByRole("heading", { name: "Fahrzeuge" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Fahrzeug anlegen" })).toHaveCount(0);
  // Einsatzbereitschaft und Werkstatt darf jede Person mit Zugang (IDA-490, IDA-495), sonst nichts.
  await klickeWennRuhig(page.getByRole("button", { name: /^Aktionen für / }).first());
  await expect(page.getByRole("menuitem")).toHaveText(["Einsatzbereitschaft ändern", "In die Werkstatt"]);
  await page.keyboard.press("Escape");

  // IDA-488: die Liste als Excel darf jede Person mit Zugang herunterladen.
  const [datei] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Excel herunterladen" }).click(),
  ]);
  expect(datei.suggestedFilename()).toMatch(/^fahrzeuge-\d{4}-\d{2}-\d{2}\.xlsx$/);

  const fremd = await browser.newPage();
  await devLogin(fremd, { host: HOST, groups: "kommplan-nutzer", callbackPath: "/" });
  const antwort = await fremd.goto(url("/"));
  // Die Middleware verweigert (`canAccess`), bevor die Seite ihren eigenen 404-Riegel erreicht.
  expect(antwort?.status()).toBe(403);
  await fremd.close();
});

test("Erstimport: Vorschau nur mit Verwaltungsrecht", async ({ page, browser }) => {
  await devLogin(page, { host: HOST, groups: "fahrzeuge-admin", callbackPath: "/erstimport" });
  await page.goto(url("/erstimport"));
  await page.waitForLoadState("networkidle");
  await warteAufGestreamteInhalte(page);
  await expect(page.getByRole("heading", { name: "Erstimport" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vorschau" })).toBeVisible();
  await expect(page.getByTestId("erstimport-summe")).toContainText("neue Fahrzeuge");
  // IDA-384: der Knopf steht oben und unten, und die Entscheidung je Zeile liegt bei 1280 px im Bild.
  await expect(page.getByRole("button", { name: /^Übernehmen/ })).toHaveCount(2);
  const tabelle = page.getByRole("table", { name: "Vorschläge des Erstimports" });
  const breite = await tabelle.evaluate((t) => {
    const huelle = t.closest(".ant-table-content, .ant-table-body, .ant-table-container") ?? t.parentElement!;
    return { inhalt: huelle.scrollWidth, sichtbar: huelle.clientWidth };
  });
  expect(breite.inhalt).toBeLessThanOrEqual(breite.sichtbar);

  const nutzer = await browser.newPage();
  await devLogin(nutzer, { host: HOST, groups: "fahrzeuge-nutzer", callbackPath: "/erstimport" });
  await nutzer.goto(url("/erstimport"));
  await expect(nutzer.getByText("Den Erstimport führt eine Person mit Verwaltungsrecht durch.")).toBeVisible();
  await expect(nutzer.getByRole("heading", { name: "Vorschau" })).toHaveCount(0);
  await nutzer.close();
});

test("das Einsatztagebuch übernimmt ein Fahrzeug aus der Fahrzeugverwaltung", async ({ page }) => {
  const kenner = `98-${Date.now() % 100_000}-1`;
  // Eine Anmeldung mit beiden Gruppen: die Sitzung gilt über die gemeinsame Cookie-Domain auf beiden Hosts.
  await devLogin(page, { host: HOST, groups: "fahrzeuge-admin,einsatzbuch-nutzer", callbackPath: "/" });
  await oeffne(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Fahrzeug anlegen" }));
  const schublade = page.getByRole("dialog");
  await schublade.getByLabel("Typ").fill("KTW");
  await schublade.getByLabel("Funkrufname").fill(`Rotkreuz Abgleich ${kenner}`);
  await schublade.getByLabel("Funkkenner").fill(kenner);
  await schublade.getByLabel("Standort").fill("Teststadt");
  await schublade.getByRole("button", { name: "Speichern" }).click();
  await expect(schublade).toBeHidden();

  await page.goto(`http://einsatzbuch.localtest.me:${E2E_PORT}/stammdaten?reiter=fahrzeuge`);
  await page.waitForLoadState("networkidle");
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Aus Fahrzeugverwaltung abgleichen" }));
  const vorschau = page.getByRole("table", { name: "Vorschau des Abgleichs mit der Fahrzeugverwaltung" });
  await expect(vorschau.locator("[data-row-key]").filter({ hasText: kenner })).toContainText("Neu");
  await page.getByRole("dialog").getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("cell", { name: `Rotkreuz Abgleich ${kenner}` })).toBeVisible();
});

test("das Lagerbuch legt ein Fahrzeug aus der Fahrzeugverwaltung an und gleicht es ab", async ({ page }) => {
  const kenner = `97-${Date.now() % 100_000}-1`;
  await devLogin(page, { host: HOST, groups: "fahrzeuge-admin,lagerbuch-admin", callbackPath: "/" });
  await oeffne(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Fahrzeug anlegen" }));
  const schublade = page.getByRole("dialog");
  await schublade.getByLabel("Typ").fill("GW-San");
  await schublade.getByLabel("Funkrufname").fill(`Rotkreuz Lager ${kenner}`);
  await schublade.getByLabel("Funkkenner").fill(kenner);
  await schublade.getByLabel("Standort").fill("Teststadt");
  await schublade.getByRole("button", { name: "Speichern" }).click();
  await expect(schublade).toBeHidden();

  await page.goto(`http://lagerbuch.localtest.me:${E2E_PORT}/verwaltung/fahrzeuge`);
  await page.waitForLoadState("networkidle");
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Neues Fahrzeug" }));
  const dialog = page.getByRole("dialog");
  const auswahl = dialog.getByLabel("Fahrzeug aus der Fahrzeugverwaltung");
  await auswahl.click();
  await auswahl.fill(kenner);
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: kenner }).click();
  const gespeichert = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/verwaltung/fahrzeuge"));
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  expect((await gespeichert).status()).toBe(200);
  // IDA-538: nach dem Anlegen öffnet sich das neue Fahrzeug.
  await expect(page.getByRole("heading", { level: 1, name: `GW-San ${kenner}` })).toBeVisible();

  await page.goto(`http://lagerbuch.localtest.me:${E2E_PORT}/verwaltung/fahrzeuge`);
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Weitere Aktionen" }));

  await klickeWennRuhig(page.getByRole("menuitem", { name: "Mit Fahrzeugverwaltung abgleichen" }));
  const vorschau = page.getByRole("table", { name: "Vorschau des Abgleichs mit der Fahrzeugverwaltung" });
  await expect(vorschau.locator("[data-row-key]").filter({ hasText: `GW-San ${kenner}` })).toContainText("Unverändert");
});

test("die Funkgeräte schlagen das Fahrzeug als Lagerort vor und gleichen es ab", async ({ page }) => {
  const kenner = `96-${Date.now() % 100_000}-1`;
  const name = `MTF ${kenner}`;
  const issi = `96${Date.now() % 10_000_000}`;
  await devLogin(page, { host: HOST, groups: "fahrzeuge-admin,radio-admin", callbackPath: "/" });
  await oeffne(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Fahrzeug anlegen" }));
  const schublade = page.getByRole("dialog");
  await schublade.getByLabel("Typ").fill("MTF");
  await schublade.getByLabel("Funkrufname").fill(`Rotkreuz Funk ${kenner}`);
  await schublade.getByLabel("Funkkenner").fill(kenner);
  await schublade.getByLabel("Standort").fill("Teststadt");
  await schublade.getByRole("button", { name: "Speichern" }).click();
  await expect(schublade).toBeHidden();

  const radio = (p: string) => `http://radio.localtest.me:${E2E_PORT}${p}`;
  await page.goto(radio("/admin/geraete"));
  await page.waitForLoadState("networkidle");
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Gerät anlegen" }));
  await page.locator("#radio-neu-issi").fill(issi);
  await page.getByRole("dialog").getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.goto(radio(`/admin/geraete?q=${issi}`));
  const zeile = page.locator("table tbody tr.ant-table-row").first();
  await expect(zeile).toBeVisible();
  const id = await zeile.getAttribute("data-row-key");
  await page.goto(radio(`/admin/geraete/${id}`));
  await page.waitForLoadState("networkidle");
  const ort = page.locator("#location");
  await ort.click();
  await ort.fill(kenner);
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: name }).click();
  const gespeichert = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/admin/geraete/${id}`));
  await page.getByRole("button", { name: "Speichern" }).click();
  expect((await gespeichert).status()).toBe(200);

  await page.goto(radio("/admin/geraete"));
  await page.waitForLoadState("networkidle");
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Mit Fahrzeugverwaltung abgleichen" }));
  const vorschau = page.getByRole("table", { name: "Vorschau des Abgleichs mit der Fahrzeugverwaltung" });
  await expect(vorschau.locator("[data-row-key]").filter({ hasText: name })).toContainText("Unverändert");
});
