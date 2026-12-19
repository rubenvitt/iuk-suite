/**
 * Erfassung im echten Browser gegen den Vite-Dev-Server, mit gestubbtem `invoke`
 * (`./stub.ts`). Deckt den Ablauf Erfassen → Frist → Versiegeln aus `App.tsx` ab, dazu die
 * Fälle, in denen die Frist während einer Bearbeitung abläuft, ein nur halb angegebenes Ende
 * und den nicht eingerichteten Rechner.
 */
import { expect, test, type Page } from "@playwright/test";

import { installiereStub } from "./stub";

interface Aufruf {
  cmd: string;
  args: { entwurf?: { vorOrt: number } };
}

/** Beginn und Ende: Das Einsatzbuch wird hinterher ausgefüllt, beides ist Pflicht (IDA-290). */
async function trageZeitenEin(page: Page, ende = true): Promise<void> {
  await page.getByLabel("Beginn · Datum").fill("2026-09-24");
  await page.getByLabel("Beginn · Uhrzeit").fill("10:05");
  if (!ende) return;
  await page.getByLabel("Ende · Datum").fill("2026-09-24");
  await page.getByLabel("Ende · Uhrzeit").fill("11:30");
}

/**
 * Öffnet das Formular, füllt die kleinste vollständige Erfassung aus (Stichwort, Beginn, Ende,
 * Ort, ein Fahrzeug, eine Person) und sendet ab. Gemeinsamer Anfang aller Tests mit abgesendetem Einsatz.
 */
async function erfasseUndSendeAb(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByText("TESTBETRIEB — nichts hiervon ist ein echter Einsatz")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Neuer Einsatz" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Einsatz absenden" })).toBeDisabled();
  await page.getByRole("button", { name: "RD 2" }).click();
  await trageZeitenEin(page);
  await page.getByLabel("Ort", { exact: true }).fill("Uelzen");
  await page.getByLabel("Fahrzeug suchen").fill("83-1");
  await page.getByLabel("Fahrzeug suchen").press("Enter");
  await page.getByLabel("Person suchen").fill("Dierks");
  await page.getByLabel("Person suchen").press("Enter");
  await page.getByRole("button", { name: "Einsatz absenden" }).click();
  await expect(page.getByText("Abgesendet · noch änderbar")).toBeVisible();
}

test("erfassen → Frist → Angaben ändern → Jetzt versiegeln", async ({ page }) => {
  await installiereStub(page, { betrieb: "test", fristSekunden: 60 });
  await erfasseUndSendeAb(page);

  await page.getByRole("button", { name: "Angaben ändern" }).click();
  // `getByLabel` allein ist hier zweideutig: Die Zähler-Knöpfe tragen `aria-label="Vor Ort
  // behandelt: weniger/mehr"`, ein Teiltreffer auf denselben Namen. Die Rolle grenzt auf das
  // Eingabefeld ein.
  await page.getByRole("textbox", { name: "Vor Ort behandelt" }).fill("2");
  await page.getByRole("button", { name: "Änderungen übernehmen" }).click();
  await page.getByRole("button", { name: "Jetzt versiegeln" }).click();

  await expect(page.getByRole("heading", { name: "Einsatz versiegelt" })).toBeVisible();
  await expect(page.getByText("Block 1 · neu")).toBeVisible();
  await expect(page.getByText(/Deine letzten Änderungen/)).toHaveCount(0);

  const absendungen = await page.evaluate(
    () => (window as unknown as { __aufrufe: Aufruf[] }).__aufrufe.filter((a) => a.cmd === "absenden"),
  );
  expect(absendungen.map((a) => a.args.entwurf?.vorOrt)).toEqual([0, 2]);
});

test("Frist läuft ab, während ungespeichert bearbeitet wird → abgesendeter Stand, Hinweis", async ({ page }) => {
  await installiereStub(page, { betrieb: "test", fristSekunden: 4 });
  await erfasseUndSendeAb(page);

  await page.getByRole("button", { name: "Angaben ändern" }).click();
  await page.getByLabel("Notizen").fill("Notiz, die nicht übernommen wird");
  // Kein Klick auf „Änderungen übernehmen“ — die Frist läuft ab, während der Entwurf nur noch
  // (verzögert) gespeichert, aber nie abgesendet wird.

  await expect(page.getByRole("heading", { name: "Einsatz versiegelt" })).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByText("Deine letzten Änderungen wurden nicht übernommen — die Frist war abgelaufen. Versiegelt ist der zuletzt abgesendete Stand."),
  ).toBeVisible();
});

test("ein Ende nur mit Datum sperrt das Absenden, mit Uhrzeit geht es", async ({ page }) => {
  await installiereStub(page, { betrieb: "test", fristSekunden: 60 });
  await page.goto("/");
  await expect(page.getByText("TESTBETRIEB — nichts hiervon ist ein echter Einsatz")).toBeVisible();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "RD 2" }).click();
  await trageZeitenEin(page, false);
  await page.getByLabel("Ort", { exact: true }).fill("Uelzen");
  await page.getByLabel("Ende · Datum").fill("2026-09-24");

  await expect(page.getByText("Ende nur mit Datum und Uhrzeit angeben.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Einsatz absenden" })).toBeDisabled();

  await page.getByLabel("Ende · Uhrzeit").fill("11:30");
  await page.getByRole("button", { name: "Einsatz absenden" }).click();
  await expect(page.getByText("Abgesendet · noch änderbar")).toBeVisible();
});

test("nicht eingerichtet: Einrichtungsfrage, Entwicklerweg nur im Debug-Build", async ({ page }) => {
  await installiereStub(page, { betrieb: null, entwicklung: false });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Diesen Rechner einrichten" })).toBeVisible();
  await expect(page.getByText("Entwickler-Einrichtung (nur Debug-Build)")).toHaveCount(0);
});

test("eine Bearbeitung, die während des Ablaufs offen bleibt, legt keinen zweiten Einsatz an", async ({ page }) => {
  await installiereStub(page, { betrieb: "test", fristSekunden: 4 });
  await erfasseUndSendeAb(page);

  await page.getByRole("button", { name: "Angaben ändern" }).click();
  await page.getByRole("textbox", { name: "Vor Ort behandelt" }).fill("5");
  // Kein Klick auf „Änderungen übernehmen“: Die Frist-Uhr der Oberfläche (`useFristUhr` in
  // `App.tsx`) fragt bei Restzeit 0 selbst `frist_pruefen` ab und schaltet die Seite um, sobald
  // eine Versiegelung zurückkommt — ein „Änderungen übernehmen“ nach Fristende kommt dadurch gar
  // nicht mehr zum Zug, der Knopf ist zu dem Zeitpunkt schon verschwunden. Genau das prüft dieser
  // Test: Es entsteht kein zweiter Einsatz aus der offen gebliebenen Bearbeitung.
  await expect(page.getByRole("heading", { name: "Einsatz versiegelt" })).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByText("Deine letzten Änderungen wurden nicht übernommen — die Frist war abgelaufen. Versiegelt ist der zuletzt abgesendete Stand."),
  ).toBeVisible();

  // Genau eine Versiegelung in der Kette und genau ein `absenden`-Aufruf — kein zweiter Einsatz.
  const s = await page.evaluate(
    () =>
      (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string) => Promise<{ kette: { anzahl: number } }> } }).__TAURI_INTERNALS__.invoke(
        "status",
      ),
  );
  expect(s.kette.anzahl).toBe(1);
  const absendungen = await page.evaluate(() => (window as unknown as { __aufrufe: Aufruf[] }).__aufrufe.filter((a) => a.cmd === "absenden"));
  expect(absendungen).toHaveLength(1);
});

test("„Testbetrieb beenden“ mit Bestätigung führt zur Einrichtungsfrage", async ({ page }) => {
  await installiereStub(page, { betrieb: "test", fristSekunden: 60 });
  await page.goto("/");
  await expect(page.getByText("TESTBETRIEB — nichts hiervon ist ein echter Einsatz")).toBeVisible();

  await page.getByRole("button", { name: "Testbetrieb beenden" }).click();
  // Titel per `getByRole("button", ...)`-Nachbarschaft nicht per Text: „Testbetrieb beenden?“ ist
  // der Dialogtitel, „Testbetrieb beenden“ (ohne Fragezeichen) der auslösende Knopf.
  await expect(page.getByRole("heading", { name: "Testbetrieb beenden?" })).toBeVisible();
  await page.getByRole("button", { name: "Testdatenbank löschen" }).click();

  await expect(page.getByRole("heading", { name: "Diesen Rechner einrichten" })).toBeVisible();
});

/**
 * Die Update-Anzeige unten rechts (DRK-497) sitzt im Formular über der Fußleiste und verdeckt
 * „Einsatz absenden“ nicht; auf der Startseite steht sie in der Ecke.
 */
test("Update-Anzeige: auf der Startseite in der Ecke, im Formular über der Fußleiste", async ({ page }) => {
  await installiereStub(page, { betrieb: "test", update: "1.2.0", updateLauf: "laedt" });
  await page.goto("/");
  const anzeige = page.locator(".update-anzeige");
  await expect(anzeige).toContainText("Update wird geladen");
  await expect(anzeige.locator(".update-spinner")).toBeVisible();
  const fenster = page.viewportSize()!;
  const inDerEcke = (await anzeige.boundingBox())!;
  expect(Math.round(fenster.width - (inDerEcke.x + inDerEcke.width))).toBe(16);
  expect(Math.round(fenster.height - (inDerEcke.y + inDerEcke.height))).toBe(16);

  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Neuer Einsatz" })).toBeVisible();
  const leiste = (await page.locator(".fussleiste").boundingBox())!;
  const knopf = (await page.getByRole("button", { name: "Einsatz absenden" }).boundingBox())!;
  const ueber = (await anzeige.boundingBox())!;
  expect(ueber.y + ueber.height).toBeLessThanOrEqual(leiste.y);
  expect(ueber.y + ueber.height).toBeLessThanOrEqual(knopf.y);
});

/**
 * Der Updater installiert und startet nur neu, solange der Startbildschirm ohne Dialog steht
 * (`darf_installieren` in `src-tauri/src/updater.rs`). Die Oberfläche meldet jeden Wechsel.
 */
test("meldet dem Updater, ob der Startbildschirm steht: Formular und Dialog nicht", async ({ page }) => {
  await installiereStub(page, { betrieb: "test", update: "1.2.0", updateLauf: "bereit" });
  await page.goto("/");
  const zuletzt = () =>
    page.evaluate(() =>
      (window as unknown as { __aufrufe: { cmd: string; args: { angezeigt?: boolean } }[] }).__aufrufe
        .filter((a) => a.cmd === "startbildschirm_melden")
        .map((a) => a.args.angezeigt)
        .at(-1),
    );
  await expect(page.locator(".update-anzeige")).toContainText("Update bereit");
  await expect.poll(zuletzt).toBe(true);

  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Neuer Einsatz" })).toBeVisible();
  await expect.poll(zuletzt).toBe(false);

  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect.poll(zuletzt).toBe(true);

  await page.getByRole("button", { name: "Testbetrieb beenden" }).click();
  await expect(page.getByRole("heading", { name: "Testbetrieb beenden?" })).toBeVisible();
  await expect.poll(zuletzt).toBe(false);
});

test("je Patient eine Zeile: Einsatznummer und wer transportiert hat gehen mit ab", async ({ page }) => {
  await installiereStub(page, { betrieb: "test", fristSekunden: 60 });
  await page.goto("/");
  await expect(page.getByText("TESTBETRIEB — nichts hiervon ist ein echter Einsatz")).toBeVisible();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "RD 2" }).click();
  await trageZeitenEin(page);
  await page.getByLabel("Ort", { exact: true }).fill("Uelzen");
  await page.getByLabel("Fahrzeug suchen").fill("83-1");
  await page.getByLabel("Fahrzeug suchen").press("Enter");

  await page.getByRole("button", { name: "Vor Ort behandelt: mehr" }).click();
  await page.getByRole("textbox", { name: "Behandelt mit Transport" }).fill("2");
  await expect(page.getByRole("textbox", { name: /^Transport, Patient \d: Einsatznummer$/ })).toHaveCount(2);
  await page.getByRole("textbox", { name: "Vor Ort, Patient 1: Einsatznummer" }).fill("2608-0200");
  await page.getByRole("textbox", { name: "Transport, Patient 1: Einsatznummer" }).fill("2608-0193");
  // Mit Vorschlagsliste (`list`) ist das Feld eine Combobox, kein Textfeld.
  await page.getByRole("combobox", { name: "Transport, Patient 1: transportiert durch" }).fill("RTW Uelzen 1-83-2");
  await page.getByRole("textbox", { name: "Transport, Patient 2: Einsatznummer" }).fill("2608-0194");
  await page.screenshot({ path: test.info().outputPath("patienten.png"), fullPage: true });
  await page.getByRole("button", { name: "Transport, Patient 1 entfernen" }).click();
  await expect(page.getByRole("textbox", { name: "Behandelt mit Transport" })).toHaveValue("1");
  await expect(page.getByRole("textbox", { name: "Transport, Patient 1: Einsatznummer" })).toHaveValue("2608-0194");

  await page.getByRole("button", { name: "Einsatz absenden" }).click();
  await expect(page.getByText("Abgesendet · noch änderbar")).toBeVisible();
  const absendungen = await page.evaluate(
    () => (window as unknown as { __aufrufe: { cmd: string; args: { entwurf: { patienten: unknown[] } } }[] }).__aufrufe.filter((a) => a.cmd === "absenden"),
  );
  expect(absendungen[0].args.entwurf.patienten).toEqual([
    { art: "vorOrt", einsatznummer: "2608-0200", durch: "" },
    { art: "transport", einsatznummer: "2608-0194", durch: "" },
  ]);
});

test("Einsatzort: PLZ 29525 steht vorn, ihre Straßen werden vorgeschlagen, die Straße setzt den Ort", async ({ page }) => {
  await installiereStub(page, { betrieb: "test", fristSekunden: 60 });
  await page.goto("/");
  await expect(page.getByText("TESTBETRIEB — nichts hiervon ist ein echter Einsatz")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Neuer Einsatz" })).toBeVisible();
  await expect(page.getByLabel("PLZ", { exact: true })).toHaveValue("29525");
  await expect(page.locator("#strassen-vorschlaege option")).toHaveCount(2);
  await page.getByLabel("Straße, Hausnummer").fill("Bahnhofstraße 12");
  await expect(page.getByLabel("Ort", { exact: true })).toHaveValue("Uelzen");
  await page.getByLabel("PLZ", { exact: true }).fill("29559");
  await expect(page.locator("#strassen-vorschlaege option")).toHaveCount(0);
  await expect(page.getByLabel("Ort", { exact: true })).toHaveValue("Uelzen");
});

