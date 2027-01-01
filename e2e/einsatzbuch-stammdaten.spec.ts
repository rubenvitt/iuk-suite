import { expect, test, type Locator, type Page } from "@playwright/test";
import { devLogin, E2E_PORT, klickeWennRuhig } from "./fixtures";
import { E2E_VORGEBAUT } from "./helpers/server";

/**
 * Stufe 2 des Einsatzbuchs: Stammdaten und Einstellungen über die Oberfläche.
 *
 * Die Spec legt ihre Stammdaten (Fahrzeuge, Personal) selbst an und hängt an jede Kennung und
 * jeden Namen eine Laufnummer, damit Wiederholungen gegen dieselbe Datenbank nicht an „gibt es
 * schon“ scheitern.
 *
 * ⚠️ SEIT TASK 4 SEEDET `e2e/seed-einsatzbuch.ts` (vor dem Next-Server, `playwright.config.ts`)
 * DAS ECHTE SCHLÜSSELPAAR mit dem Entwicklungs-KEK — die Anmeldeseite braucht ein echtes Paar für
 * `art=echt`, sonst antwortet `einrichten` mit `503 kein_echtes_paar`. Damit meldet
 * `schluesselStatus` immer `kek: "ok"`, `paar: "ok"`; ob der KEK-Hinweis auf der Übersicht trotzdem
 * erscheint, entscheidet allein `entwicklungsKekInProduktion` (`_lib/schluessel/status.ts`), und
 * die hängt von `NODE_ENV` ab, also von `E2E_VORGEBAUT` (`e2e/helpers/server.ts`):
 * - `next dev` (lokal, `E2E_VORGEBAUT` ungesetzt) läuft mit `NODE_ENV=development` — kein Hinweis.
 * - der vorgebaute Stand (`E2E_VORGEBAUT=1`; so fährt die CI, Job `e2e`) läuft mit
 *   `NODE_ENV=production` — `entwicklungsKekInProduktion: true`, „Die Verschlüsselung läuft mit einem Testschlüssel“
 *   (`KekHinweis.tsx`) steht auf der Übersicht. Der erste Testfall unten prüft deshalb je nach
 *   `E2E_VORGEBAUT` das eine oder das andere.
 *
 * Greifer:
 * - Kartentabelle rendert Tabelle UND Karten ins HTML (CSS schaltet). Zeilen deshalb über die
 *   benannte Tabelle und `[data-row-key]` (Falle 14), Texte in einer Zeile ebenso — ein
 *   bloßes `getByText` träfe die verborgene Karte mit.
 * - Die Vorschau im Import trägt eigene `[data-row-key]`; die Personalzeile nach „Übernehmen“
 *   wird deshalb in der Tabelle „Personal“ gesucht, sonst träfe der Greifer während der
 *   Schließanimation auch die Vorschauzeile.
 * - Labels exakt: ab acht Zeilen hat die Schmalsteuerung Felder wie „Typ filtern“.
 */
const HOST = "einsatzbuch.localtest.me";
const url = (p: string) => `http://${HOST}:${E2E_PORT}${p}`;

/** Eingaben erst nach der Hydrierung — sonst landet `fill` im Server-HTML und der State bleibt alt. */
async function oeffne(page: Page, pfad: string): Promise<void> {
  await page.goto(url(pfad));
  await page.waitForLoadState("networkidle");
}

test.beforeEach(async ({ page }) => {
  await devLogin(page, { host: HOST, groups: "einsatzbuch-nutzer", callbackPath: "/" });
});

test("Übersicht, Stammdaten und Einstellungen antworten mit 200; der Entwicklungs-KEK-Hinweis erscheint nur im vorgebauten Server", async ({ page }) => {
  for (const pfad of ["/", "/stammdaten", "/stammdaten?reiter=personal", "/einstellungen"]) {
    expect((await page.goto(url(pfad)))?.status(), pfad).toBe(200);
  }
  await page.goto(url("/"));
  const hinweis = page.getByTestId("kek-hinweis");
  if (E2E_VORGEBAUT) {
    await expect(hinweis).toHaveCount(1);
    await expect(hinweis).toHaveAttribute("data-ursache", "entwicklungs_kek");
  } else {
    await expect(hinweis).toHaveCount(0);
  }
});

test("Stammdaten-Durchlauf: Fahrzeug anlegen, bearbeiten, deaktivieren; Personal per CSV", async ({ page }) => {
  const kennung = `99-83-${Date.now() % 100000}`;
  await oeffne(page, "/stammdaten");
  await klickeWennRuhig(page.getByRole("button", { name: "Fahrzeug anlegen" }));
  await page.getByLabel("Typ", { exact: true }).fill("RTW");
  await page.getByLabel("Kennung", { exact: true }).fill(kennung);
  await page.getByLabel("Funkrufname", { exact: true }).fill(`Rotkreuz Probe ${kennung}`);
  await page.getByLabel("Standort", { exact: true }).fill("Probe");
  await page.getByRole("button", { name: "Speichern" }).click();
  const zeile = page.getByRole("table", { name: "Fahrzeuge" }).locator("[data-row-key]", { hasText: kennung });
  await expect(zeile).toBeVisible();

  // IDA-393: Bearbeiten und (De-)Aktivieren stehen im Aktionsmenü der Zeile.
  const menue = zeile.getByRole("button", { name: `Aktionen für ${kennung}` });
  await menue.click();
  await page.getByRole("menuitem", { name: "Bearbeiten" }).click();
  await page.getByLabel("Funkrufname", { exact: true }).fill(`Rotkreuz Probe ${kennung} neu`);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(zeile).toContainText("neu");
  await menue.click();
  await page.getByRole("menuitem", { name: "Deaktivieren" }).click();
  await expect(zeile).toContainText("inaktiv");
  await menue.click();
  await expect(page.getByRole("menuitem", { name: "Aktivieren" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: /Personal/ }).click();
  await expect(page).toHaveURL(/reiter=personal/);
  await klickeWennRuhig(page.getByRole("button", { name: "CSV importieren" }));
  const name = `Probe${Date.now() % 100000}, Jürgen`;
  await page.getByLabel("CSV-Datei").setInputFiles({
    name: "personal.csv", mimeType: "text/csv",
    buffer: Buffer.from(`name;quali\n${name};SanH\nOhne Komma;SanH\n`, "utf8"),
  });
  // Die ganze Zählzeile, exakt: `getByText("1 neu")` träfe als Teilstring auch den Funkrufnamen oben,
  // sobald die zufällige Kennung auf 1 endet („… 99-83-45701 neu“) — gemessen in der CI von #304.
  await expect(page.getByText("1 neu · 0 geändert · 0 unverändert · 1 mit Fehler", { exact: true })).toBeVisible();
  const vorschau = page.getByRole("table", { name: "Vorschau des Imports" });
  await expect(vorschau.getByText("Name bitte als „Nachname, Vorname“")).toBeVisible();
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByText("1 angelegt, 0 geändert.")).toBeVisible();
  await expect(page.getByRole("table", { name: "Personal" }).locator("[data-row-key]", { hasText: name })).toBeVisible();
  // Die Fehlerzeile ist nicht geschrieben worden.
  await expect(page.getByRole("table", { name: "Personal" }).locator("[data-row-key]", { hasText: "Ohne Komma" })).toHaveCount(0);

  // Die URL bleibt die Quelle: „Stammdaten“ in der Seitenleiste (ohne `?reiter=`) führt zurück auf Fahrzeuge.
  await page.getByRole("link", { name: "Stammdaten" }).click();
  await expect(page).not.toHaveURL(/reiter=/);
  await expect(page.getByRole("tab", { name: /Fahrzeuge/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Fahrzeug anlegen" })).toBeVisible();
});

test("Person anlegen: Qualifikation aus der Liste über die volle Breite, kein Ortsverein (DRK-488)", async ({ page }) => {
  const name = `Probe${Date.now() % 100000}, Sina`;
  await oeffne(page, "/stammdaten?reiter=personal");
  await klickeWennRuhig(page.getByRole("button", { name: "Person anlegen" }));
  const formular = page.getByRole("dialog");
  await expect(formular.getByText("Ortsverein")).toHaveCount(0);
  await formular.getByLabel("Name (Nachname, Vorname)").fill(name);
  // Vorher schrumpfte das Auswahlfeld auf die Breite seines Werts (Screenshot in DRK-488).
  const breite = async (el: Locator) => (await el.boundingBox())?.width ?? 0;
  const auswahl = formular.locator(".ant-select").first();
  expect(await breite(auswahl)).toBeCloseTo(await breite(formular.getByLabel("Name (Nachname, Vorname)")), 0);
  await auswahl.click();
  // Die sichtbaren Einträge: `role=option` tragen bei antd nur die zwei Einträge der versteckten
  // Zugänglichkeitsliste, und die nur mit dem Wert.
  const optionen = page.locator(".ant-select-item-option");
  await expect(optionen).toHaveText([
    "NotSan – Notfallsanitäter", "RettAss – Rettungsassistent", "RS – Rettungssanitäter",
    "SiK – Sanitäter im Katastrophenschutz", "SanH – Sanitätshelfer",
  ]);
  await optionen.filter({ hasText: "SiK – Sanitäter im Katastrophenschutz" }).click();
  await formular.getByRole("button", { name: "Speichern" }).click();
  const zeile = page.getByRole("table", { name: "Personal" }).locator("[data-row-key]", { hasText: name });
  await expect(zeile).toContainText("SiK");
  await expect(page.getByRole("table", { name: "Personal" }).getByRole("columnheader", { name: /Ortsverein/ })).toHaveCount(0);
});

test("Qualifikation anlegen, umbenennen, in der Personalauswahl finden und wieder entfernen (IDA-282)", async ({ page }) => {
  const kurz = `Q${Date.now() % 100000}`;
  await oeffne(page, "/stammdaten?reiter=qualifikationen");
  const tabelle = page.getByRole("table", { name: "Qualifikationen" });
  await expect(tabelle.locator("[data-row-key]", { hasText: "Notfallsanitäter" })).toBeVisible();
  await expect(page.getByRole("button", { name: "CSV importieren" })).toHaveCount(0);

  await klickeWennRuhig(page.getByRole("button", { name: "Qualifikation anlegen" }));
  const formular = page.getByRole("dialog");
  await formular.getByLabel("Kurzform", { exact: true }).fill(kurz);
  await formular.getByLabel("Bezeichnung", { exact: true }).fill("Probequalifikation");
  await formular.getByRole("button", { name: "Speichern" }).click();
  const zeile = tabelle.locator("[data-row-key]", { hasText: "Probequalifikation" });
  await expect(zeile).toContainText(kurz);

  await zeile.getByRole("button", { name: "Bearbeiten" }).click();
  await formular.getByLabel("Kurzform", { exact: true }).fill(`${kurz}b`);
  await formular.getByRole("button", { name: "Speichern" }).click();
  await expect(zeile).toContainText(`${kurz}b`);

  // Die neue Qualifikation steht in der Auswahl des Personalformulars, hinter den fünf aus der Migration.
  await page.getByRole("tab", { name: /Personal/ }).click();
  await klickeWennRuhig(page.getByRole("button", { name: "Person anlegen" }));
  await formular.locator(".ant-select").first().click();
  await expect(page.locator(".ant-select-item-option").last()).toHaveText(`${kurz}b – Probequalifikation`);
  await page.keyboard.press("Escape");
  await formular.getByRole("button", { name: "Abbrechen" }).click();

  await page.getByRole("tab", { name: /Qualifikationen/ }).click();
  await zeile.getByRole("button", { name: "Entfernen" }).click();
  await page.locator(".ant-popconfirm").getByRole("button", { name: "Entfernen" }).click();
  await expect(zeile).toHaveCount(0);
});

test("Einstellungen: speichern, neu laden, ungültige Frist wird abgelehnt", async ({ page }) => {
  await oeffne(page, "/einstellungen");
  const frist = page.getByLabel("Änderungsfrist nach dem Absenden");
  await frist.fill("30");
  await klickeWennRuhig(page.getByRole("button", { name: "Speichern" }));
  await expect(page.getByText("Gespeichert.")).toBeVisible();

  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(frist).toHaveValue("30");
  await frist.fill("121");
  await klickeWennRuhig(page.getByRole("button", { name: "Speichern" }));
  await expect(page.locator("#einstellung-frist-fehler")).toHaveText("Die Änderungsfrist darf höchstens 120 Minuten lang sein.");
  // Die abgelehnte Eingabe übersteht das Neuladen auf dem Gerät (IDA-358) …
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(frist).toHaveValue("121");
  await expect(page.getByText("Eingaben wiederhergestellt.")).toBeVisible();
  // … in der Datenbank steht sie weder still geklemmt als 120 noch sonst wie.
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("iuk-entwurf:")) localStorage.removeItem(k);
  });
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(frist).toHaveValue("30");

  await frist.fill("15");
  await klickeWennRuhig(page.getByRole("button", { name: "Speichern" }));
  await expect(page.getByText("Gespeichert.")).toBeVisible();
});
