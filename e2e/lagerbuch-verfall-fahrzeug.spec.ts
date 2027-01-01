import { test, expect } from "@playwright/test";
import { devLogin, klickeWennRuhig } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * ABGELAUFENES MATERIAL JE FAHRZEUG (DRK-298).
 *
 * ⚠️ WARUM DIESE SPEC NEBEN `FahrzeugVerfallTabelle.test.tsx` UND
 * `FahrzeugeListe.test.tsx` STEHT — ZWEI AUSSAGEN, DIE NUR EIN ECHTER ABRUF
 * MACHEN KANN:
 *
 * (1) `/verwaltung/verfall` ANTWORTET UEBERHAUPT. Auf der Seite steht seit
 *     diesem Ticket eine Tabelle, und antds `Table` ist selbst eine
 *     Client-Komponente: ein `columns[].render`, das in der Server Component
 *     entstuende, waere eine gewoehnliche Funktion, die React nicht ueber die
 *     RSC-Grenze reicht — HTTP 500 fuer die ganze Seite. `typecheck` und
 *     `build` bleiben dabei gruen, und ein `mount()` in jsdom ist ein einziger
 *     JS-Prozess OHNE RSC-Grenze, kann es also strukturell nicht sehen
 *     (Falle 9, `CLAUDE.md`). Nur der Statuscode hier zeigt es.
 *
 * (2) DIE ZEILEN KOMMEN AUS DER DATENBANK, nicht aus einer Fixture. Vitest
 *     prueft die Tabelle gegen erfundene Zeilen; dass `lagerortVerfallListe`
 *     eine abgelaufene Meldung ueberhaupt liefert und die Server Component ihre
 *     Ampel richtig aufloest, steht erst hier fest.
 *
 * Der Seed liefert zwei eigene, inaktive Fahrzeuge (`fahrzeugVerfallFixtures`).
 * Die Spec SCHREIBT NICHTS und endet im Ausgangszustand.
 */
test.describe("Abgelaufenes Material je Fahrzeug", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  const MELDUNG = "[data-zeile='ort|e2e-verfall-fahrzeug|e2e-verfall-artikel']";
  const ANDERE = "[data-zeile='ort|e2e-verfall-fahrzeug-2|e2e-verfall-artikel']";

  test("die Verfallsliste trägt die Meldung mit Artikel, Monat und Fahrzeug", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/verfall"));
    // Eine 500er Seite wäre hier schon entschieden, nicht erst im Zeitbudget der Sichtbarkeit.
    expect(antwort!.status()).toBe(200);

    const zeile = page.getByRole("region", { name: "Abgelaufen" }).locator(MELDUNG);
    await expect(zeile).toContainText("E2E Verfall-RTW");
    await expect(zeile).toContainText("E2E Verfall NaCl");
    // `fmtVerfall` ist das Monatsformat des ganzen Moduls: „01/20“, nicht „01/2020“.
    await expect(zeile).toContainText("01/20");
    // Der Weg zur Austauschliste. Ausgesondert wird dort, nicht von hier.
    await expect(zeile.locator("a")).toHaveAttribute("href", "/verwaltung/fahrzeuge/e2e-verfall-fahrzeug");
    await expect(zeile.getByRole("button")).toHaveCount(0);
  });

  test("die Meldungen lassen sich auf ein Fahrzeug eingrenzen", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/verfall"));
    expect(antwort!.status()).toBe(200);
    await page.waitForLoadState("networkidle");

    // Beide Fahrzeuge stehen zuerst da, sonst prüfte das Eingrenzen nichts.
    await expect(page.locator(MELDUNG)).toBeVisible();
    await expect(page.locator(ANDERE)).toBeVisible();
    await page.getByRole("searchbox").fill("E2E Verfall-RTW");
    await expect(page.locator(ANDERE)).toHaveCount(0);
    await expect(page.locator(MELDUNG)).toBeVisible();
  });

  /**
   * ⚠️ DER TEIL, DEN DIE VERFALLSEITE NICHT BEANTWORTEN KANN. Sie zeigt nur
   * vorhandene Meldungen — ein Fahrzeug ohne Meldung fehlt dort einfach, und
   * „nichts faellig" ist von „nie angesehen" nicht zu unterscheiden. In der
   * Fahrzeugliste hat jedes Fahrzeug eine Zeile, also steht die Antwort dort.
   *
   * ⚠️ DIE KARTE SAGT ROT NUR, WO ETWAS ZU TUN IST (IDA-538). „Verfall fehlt bei
   * 1 von 1" steht erst da, wenn sonst nichts fehlt; `karten.test.ts` prueft den
   * Wortlaut.
   */
  test("die Fahrzeugliste trennt abgelaufen von nie angesehen", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge"));
    expect(antwort!.status()).toBe(200);

    await klickeWennRuhig(page.getByRole("searchbox").first());
    await page.getByRole("searchbox").first().fill("E2E ");

    const karte = (id: string) => page.locator(`[data-rolle='karte'][href$='/fahrzeuge/${id}']`);
    await expect(karte("e2e-verfall-fahrzeug")).toContainText("1 abgelaufen");
    await expect(karte("e2e-ungepflegt-fahrzeug")).not.toContainText("abgelaufen");
  });
});
