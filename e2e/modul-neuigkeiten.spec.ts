import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import Database from "better-sqlite3";
import { registerAuditFunctions } from "@/core/audit/context";
import { devLogin, E2E_PORT, warteAufGestreamteInhalte } from "./fixtures";

/**
 * NEUIGKEITEN IM MODUL — am Desktop im Menü, am Telefon über dem Inhalt (`core/shell/ModulNeuigkeiten.tsx`).
 *
 * Warum ein echter Abruf: die Zeile hängt in `FullShell` über JEDER Seite jedes Moduls und kommt als
 * Server-Daten in eine Client-Insel — die Naht, an der Falle 6 und 9 HTTP 500 geben, ohne dass Vitest
 * es sieht. Und das Merken läuft über eine Server Action in die Portal-Datenbank, über Hosts hinweg.
 *
 * WELCHE NOTIZEN NEU SIND, HÄNGT AM HEUTIGEN TAG (Erstbesuchsfenster, 14 Tage). Damit der Test nicht
 * mit dem Kalender kippt, bekommt jede Person hier einen Portal-Stand vom 1. Januar 2000: dann ist
 * jede Notiz, die sie sehen darf, ungelesen. Eine eigene E-Mail je Test, damit kein Stand aus einem
 * anderen Lauf hineinspielt (`dev:<email>` ist die Personen-ID, `core/auth/config.ts`).
 */

const DB_PFAD = "./.data/e2e/portal.db";
const WARTUNG = "wartung.localtest.me";
const HINWEIS = '[data-testid="modul-neuigkeiten"]';

function neuePerson(): string {
  const email = `neu-${randomUUID().slice(0, 8)}@localtest.me`;
  expect(existsSync(DB_PFAD), `${DB_PFAD} fehlt — läuft der e2e-Server mit DATA_DIR=./.data/e2e?`).toBe(true);
  const sqlite = new Database(DB_PFAD);
  registerAuditFunctions(sqlite);
  try {
    sqlite.pragma("busy_timeout = 5000");
    sqlite
      .prepare(
        "INSERT INTO launcher_vorlieben (person_id, angeheftet, zuletzt, aktualisiert_am, neuigkeiten_gesehen) VALUES (?, '[]', '[]', ?, ?)",
      )
      .run(`dev:${email}`, Math.floor(Date.now() / 1000), JSON.stringify({ bis: "2000-01-01", schluessel: [] }));
  } finally {
    sqlite.close();
  }
  return email;
}

async function oeffneWartung(page: Page, email: string) {
  await devLogin(page, { host: WARTUNG, email, groups: "wartung-nutzer" });
  await warteAufGestreamteInhalte(page);
}

test("am Desktop steht der Hinweis im Menü, öffnet ein Blatt, merkt sich das Lesen und bleibt danach weg", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const email = neuePerson();
  await oeffneWartung(page, email);

  // Über dem Inhalt steht am Desktop nichts — der Hinweis wohnt im Menü unter der App.
  await expect(page.locator(HINWEIS)).toBeHidden();
  const zeile = page.getByTestId("menue-neuigkeiten");
  await expect(zeile).toBeVisible();
  const knopf = page.getByTestId("menue-neuigkeiten-knopf");
  await expect(knopf).toHaveAttribute("aria-expanded", "false");

  const gemerkt = page.waitForResponse(
    (r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes('"wartung"'),
  );
  await knopf.click();
  expect((await gemerkt).ok()).toBe(true);
  const blatt = page.getByTestId("menue-neuigkeiten-blatt");
  await expect(blatt).toBeVisible();
  await expect(blatt).toContainText("Neu in Gerätewartung");
  await expect(blatt.getByTestId("modul-neuigkeit")).toHaveCount(3);
  await expect(blatt.getByRole("link")).toHaveAttribute("href", /\/neuigkeiten#/);

  // Das Blatt liegt rechts neben dem Menü und ragt nicht aus dem Fenster.
  const menue = (await page.getByTestId("suite-header").boundingBox())!;
  // Nach der Einblendung gemessen: während der Feder ist das Blatt noch verschoben.
  await expect.poll(async () => (await blatt.boundingBox())!.x).toBeGreaterThanOrEqual(menue.x + menue.width);
  const kasten = (await blatt.boundingBox())!;
  expect(kasten.x + kasten.width).toBeLessThanOrEqual(1280);

  // Escape schließt das Blatt und schickt die Zeile weg.
  await page.keyboard.press("Escape");
  await expect(blatt).toHaveCount(0);
  await expect(zeile).toHaveCount(0);

  await page.reload();
  await warteAufGestreamteInhalte(page);
  await expect(page.getByTestId("suite-header")).toBeVisible();
  await expect(page.getByTestId("menue-neuigkeiten")).toHaveCount(0);

  // Gelesen gilt nur für dieses Modul: im Portal stehen die Portal-Notizen weiter da.
  await page.goto(`http://portal.localtest.me:${E2E_PORT}/`);
  await warteAufGestreamteInhalte(page);
  await expect(page.getByTestId("menue-neuigkeiten")).toBeVisible();
});

test("am Telefon steht die Zeile über dem Inhalt, klappt auf und ist nach dem Zuklappen weg", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const email = neuePerson();
  await oeffneWartung(page, email);

  const hinweis = page.locator(HINWEIS);
  await expect(hinweis).toBeVisible();
  await expect(hinweis).toContainText("Neu in Gerätewartung");
  const umschalter = page.getByTestId("modul-neuigkeiten-umschalter");
  await expect(page.getByTestId("modul-neuigkeit").first()).toBeHidden();

  const gemerkt = page.waitForResponse(
    (r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes('"wartung"'),
  );
  await umschalter.click();
  expect((await gemerkt).ok()).toBe(true);
  await expect(hinweis.getByTestId("modul-neuigkeit")).toHaveCount(3);
  await expect(hinweis.getByTestId("modul-neuigkeit").first()).toBeVisible();

  await umschalter.click();
  await expect(hinweis).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("menue-knopf")).toBeVisible();
  await expect(page.locator(HINWEIS)).toHaveCount(0);
});

test("das Kreuz schließt ohne Aufklappen, und auf der Neuigkeiten-Seite steht die Zeile nicht", async ({ page }) => {
  const email = neuePerson();
  await devLogin(page, { host: "portal.localtest.me", email, groups: "wartung-nutzer", callbackPath: "/neuigkeiten" });
  await warteAufGestreamteInhalte(page);
  await expect(page.getByTestId("neuigkeiten")).toBeVisible();
  await expect(page.locator(HINWEIS)).toHaveCount(0);
  await expect(page.getByTestId("menue-neuigkeiten")).toHaveCount(0);

  // Die Seite hat alles gesehen gemerkt: im Portal kommt die Zeile nicht wieder.
  await page.goto(`http://portal.localtest.me:${E2E_PORT}/`);
  await warteAufGestreamteInhalte(page);
  await expect(page.getByTestId("suite-header")).toBeVisible();
  await expect(page.locator(HINWEIS)).toHaveCount(0);
  await expect(page.getByTestId("menue-neuigkeiten")).toHaveCount(0);

  // Und in den Modulen auch nicht — wer die Seite gelesen hat, hat die Notizen gesehen.
  await page.goto(`http://${WARTUNG}:${E2E_PORT}/`);
  await expect(page.getByTestId("suite-header")).toBeVisible();
  await expect(page.locator(HINWEIS)).toHaveCount(0);
  await expect(page.getByTestId("menue-neuigkeiten")).toHaveCount(0);
});

test("das Kreuz schickt die Zeile weg", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const email = neuePerson();
  await oeffneWartung(page, email);
  const gemerkt = page.waitForResponse(
    (r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes('"wartung"'),
  );
  await page.getByTestId("modul-neuigkeiten-schliessen").click();
  expect((await gemerkt).ok()).toBe(true);
  await expect(page.locator(HINWEIS)).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("menue-knopf")).toBeVisible();
  await expect(page.locator(HINWEIS)).toHaveCount(0);
});

for (const breite of [320, 390]) {
  test(`bei ${breite}px läuft nichts seitlich über, zu und aufgeklappt`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 800 });
    const email = neuePerson();
    await oeffneWartung(page, email);
    const hinweis = page.locator(HINWEIS);
    await expect(hinweis).toBeVisible();

    const ueberlauf = () =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await ueberlauf()).toBeLessThanOrEqual(0);
    const kasten = await hinweis.boundingBox();
    expect(kasten!.x + kasten!.width).toBeLessThanOrEqual(breite);

    await page.getByTestId("modul-neuigkeiten-umschalter").click();
    await expect(page.getByTestId("modul-neuigkeit").first()).toBeVisible();
    expect(await ueberlauf()).toBeLessThanOrEqual(0);
  });
}
