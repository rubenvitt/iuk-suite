import { expect, test } from "@playwright/test";
import { devLogin, E2E_PORT, warteAufGestreamteInhalte } from "./fixtures";
import { E2E_TECHNIK_FAHRZEUG_ID } from "./helpers/fahrzeuge";
import { E2E_TECHNIK_EINHEIT_ID, E2E_TOKEN_TECHNIK, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * IDA-490, Etappe 2 — DER TECHNISCHE CHECK VOM FAHRZEUG-QR BIS IN DIE VERWALTUNG. Die Karte `E2E_TOKEN_TECHNIK`
 * hängt an einer Lagerbuch-Einheit, die mit `E2E_TECHNIK_FAHRZEUG_ID` verknüpft ist (beide Seeds). Ohne Anmeldung:
 * Karte → „Fahrzeug prüfen“ → „Technik prüfen“ → Übergang auf den Host der Fahrzeugverwaltung → Check mit einem neuen Mangel
 * „nicht einsatzbereit“ → abschließen. Danach steht in der Verwaltung die Meldung, und das Fahrzeug ist rot.
 * Dieselbe Sendung ein zweites Mal legt nichts doppelt an.
 *
 * Nur diese Spec liest das Fahrzeug: es ist danach gesperrt.
 */
const FAHRZEUGE = `http://fahrzeuge.localtest.me:${E2E_PORT}`;
const BESCHREIBUNG = `E2E Bremslicht hinten links ohne Funktion ${Date.now() % 100_000}`;

test("Technischer Check aus dem Lagerbuch: neuer Mangel sperrt das Fahrzeug, Verwaltung sieht ihn", async ({ page, browser, request }) => {
  // Falle 10: der POST soll nicht in die Erstkompilierung des Route Handlers laufen.
  await request.get(`${FAHRZEUGE}/technik/senden`, { maxRedirects: 0 }).catch(() => undefined);

  await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_TECHNIK}`));
  await page.waitForURL((u) => u.pathname === "/helfer/fahrzeug" && u.searchParams.get("fz") === E2E_TECHNIK_EINHEIT_ID);
  await expect(page.locator("[data-rolle='wahl-kurz']")).toContainText("Kurz-Check");
  await expect(page.locator("[data-rolle='einsatz']")).toHaveText("einsatzbereit");

  await page.locator("[data-rolle='wahl-technik']").click();
  await page.waitForURL((u) => u.hostname === "fahrzeuge.localtest.me" && u.pathname === "/technik");
  await warteAufGestreamteInhalte(page);
  await expect(page.locator("[data-rolle='fahrzeug-titel']")).toContainText("99-65-1");

  await page.getByLabel("Vor- und Nachname").fill("Erika Beispiel");
  await page.locator("[data-rolle='km']").fill("50100");

  const punkte = page.locator("[data-rolle='punkt']");
  const anzahl = await punkte.count();
  expect(anzahl, "die Vorlage hat Prüfpunkte").toBeGreaterThan(1);
  for (let i = 0; i < anzahl; i++) {
    const punkt = punkte.nth(i);
    const voll = punkt.getByRole("radio", { name: "voll", exact: true });
    if (await voll.count() > 0) await voll.click();
    await punkt.getByRole("radio", { name: i === 0 ? "Mangel" : "In Ordnung", exact: true }).click();
  }
  const mangel = page.locator("[data-rolle='mangel']");
  await expect(mangel).toHaveCount(1);
  await mangel.locator("[data-rolle='beschreibung']").fill(BESCHREIBUNG);
  await mangel.getByRole("radio", { name: "Nicht einsatzbereit", exact: true }).click();
  await expect(mangel.locator("[data-rolle='sperren']")).toBeVisible();

  const gesendet = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/technik/senden");
  const antwort = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/technik/senden");
  await page.locator("[data-rolle='abschliessen']").click();
  expect((await antwort).status(), "der Check wird gespeichert").toBe(200);
  await expect(page.locator("[data-rolle='check-fertig']")).toContainText("Check gespeichert");
  await expect(page.locator("[data-rolle='check-fertig']")).toContainText("nicht einsatzbereit");

  // Dieselbe Sendung noch einmal (Netz weg, erneut gesendet): angenommen, nichts doppelt.
  const anfrage = await gesendet;
  const nochmal = await page.request.post(anfrage.url(), {
    headers: { "content-type": (await anfrage.allHeaders())["content-type"], origin: FAHRZEUGE },
    data: anfrage.postDataBuffer()!,
  });
  expect(nochmal.status(), await nochmal.text()).toBe(200);

  // Erneut geöffnet: die Begründung der Sperre bricht um und bleibt in ihrer Karte.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${FAHRZEUGE}/technik`);
  await warteAufGestreamteInhalte(page);
  const grund = page.locator("[data-rolle='einsatz-text']");
  await expect(grund).toContainText("E2E Bremslicht");
  expect(await grund.evaluate((e) => e.scrollWidth <= e.clientWidth), "Begründung ragt nicht heraus").toBe(true);

  // Die Verwaltung: eine Meldung, das Fahrzeug rot.
  const verwaltung = await browser.newContext();
  const seite = await verwaltung.newPage();
  await devLogin(seite, { host: "fahrzeuge.localtest.me", groups: "fahrzeuge-admin", callbackPath: "/meldungen" });
  await seite.goto(`${FAHRZEUGE}/meldungen`);
  await warteAufGestreamteInhalte(seite);
  const zeilen = seite.getByRole("table", { name: "Meldungen" }).locator("[data-row-key]").filter({ hasText: BESCHREIBUNG });
  await expect(zeilen).toHaveCount(1);
  await seite.goto(`${FAHRZEUGE}/fahrzeug/${E2E_TECHNIK_FAHRZEUG_ID}`);
  await warteAufGestreamteInhalte(seite);
  await expect(seite.getByText("nicht einsatzbereit").first()).toBeVisible();
  await verwaltung.close();
});
