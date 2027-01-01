import { expect, test, type Page } from "@playwright/test";
import { devLogin, klickeWennRuhig } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";
import { waehlePille } from "./helpers/verwaltung";

/**
 * DRK-344 — die Vorgangsart im Journal.
 *
 * WARUM EIN ECHTER BROWSER, obwohl die Ableitung eine reine Funktion ist und in
 * `_lib/vorgang.test.ts` geprueft wird: die Kette geht ueber DREI Grenzen, die
 * Vitest strukturell nicht kennt.
 *
 *  1. `_lib/vorgang.ts` wird von einer Server Component UND einer Client-Insel
 *     gelesen. Eine Direktive darauf machte aus dem Wert eine Client-Referenz —
 *     HTTP 500 fuer die ganze Seite, und `build` sieht das nicht (Falle 6). In
 *     Vitest ist `"use client"` eine wirkungslose Zeichenkette; der Quelltext-
 *     Scan dort faengt die naheliegende Verdrahtung, nicht den echten Abruf.
 *  2. Der Filter ist SERVERSEITIGES SQL. Die `LIKE`-Bedingung laeuft gegen
 *     echtes SQLite — eine jsdom-Tabelle kann sie gar nicht ausfuehren.
 *  3. Der Weg geht durch die ADRESSZEILE (`?typ=…`) und damit durch die
 *     Normalisierung, die Seite und Nachschlag gemeinsam fahren.
 *
 * Die vier Buchungen gehoeren allein diesem Spec (`seed-lagerbuch.ts`,
 * `vorgangFixtures`).
 */
/**
 * ⚠️ DER NAME TRAEGT KEIN WORT, NACH DEM EIN ANDERER SPEC SUCHT — die
 * Begruendung steht am Seed (`vorgangFixtures`). Kurz: alle Specs teilen EINE
 * Datenbank.
 */
const ARTIKEL = "E2E Vorgang Wundauflage";

const buchungen = (page: Page) => page.locator("[data-zeile^='e2e-vorgang-']");

/**
 * ⚠️ DIE ANTWORT WIRD GEPRUEFT, NICHT NUR DIE SPAETERE ANZEIGE (CLAUDE.md,
 * zweite Testregel aus Falle 10) — und hier ist das kein Formalismus, sondern
 * der Kern dieses Specs.
 *
 * Er existiert, um den HTTP 500 zu fangen, den eine Direktive auf einem Modul
 * ausloest, das beide React-Ebenen lesen (Falle 6). Genau dann liefert diese
 * Seite eine Fehlerseite OHNE Tabelle — und ohne die Zusicherung hier liefe der
 * Test in eine Greiferzusicherung, die „Element nicht gefunden" meldet. Das
 * klingt nach einem Fehler in der Anzeige und schickt den naechsten Leser in
 * die falsche Richtung; der Spec verfehlte seinen eigenen Zweck auf halber
 * Strecke. Dasselbe gilt fuer jede 404 aus einem verrutschten Pfad.
 */
async function journal(page: Page, suche: string): Promise<void> {
  const antwort = await page.goto(lagerbuchUrl(`/verwaltung/journal?${suche}`));
  expect(antwort?.status(), `Journal ?${suche}: HTTP`).toBe(200);
  await page.waitForLoadState("networkidle");
}

test.describe("lagerbuch — Vorgangsart im Journal (DRK-344)", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  test("Aussonderung und Inventur stehen als eigener Vorgang da", async ({ page }) => {
    await journal(page, `q=${encodeURIComponent(ARTIKEL)}`);

    // Jede Art in ihrer Zeile, der Kommentar daneben.
    await expect(buchungen(page)).toHaveCount(4);
    for (const [art, kommentar] of [
      ["Aussonderung", "E2E abgelaufen entsorgt"],
      ["Inventur", "E2E Jahresinventur"],
      ["Korrektur", "E2E verzählt"],
    ]) await expect(buchungen(page).filter({ hasText: kommentar })).toContainText(art);
    await expect(buchungen(page).filter({ hasText: "Wareneingang" })).toHaveCount(1);
  });

  test("der Filter „Aussonderung“ trifft genau die eine Zeile", async ({ page }) => {
    // ⚠️ DER SCHLUESSEL HEISST WEITER `typ`: gespeicherte Journal-Links tragen
    // ihn. Der WERT ist die neue Vorgangsart.
    await journal(page, `q=${encodeURIComponent(ARTIKEL)}&typ=aussondern`);

    await expect(buchungen(page)).toHaveCount(1);
    await expect(page.locator("[data-zeile='e2e-vorgang-aussonderung']"))
      .toContainText("Aussonderung");
  });

  test("„Korrektur“ zeigt die Handkorrektur und NICHT die verfeinerten Arten", async ({ page }) => {
    /**
     * ⚠️ DIE ZEILE OHNE REFERENZ IST DER EIGENTLICHE FALL. `referenz NOT LIKE
     * '…'` ist fuer `referenz IS NULL` nicht wahr, sondern NULL — und NULL ist
     * in einem WHERE falsch. Ohne den ausgeschriebenen `IS NULL`-Zweig
     * verschwaende ausgerechnet die haeufigste Zeile, und zwar still: die
     * Tabelle zeigte nur weniger.
     */
    await journal(page, `q=${encodeURIComponent(ARTIKEL)}&typ=korrektur`);

    await expect(page.locator("[data-zeile='e2e-vorgang-handkorrektur']")).toBeVisible();
    await expect(page.locator("[data-zeile='e2e-vorgang-aussonderung']")).toHaveCount(0);
    await expect(page.locator("[data-zeile='e2e-vorgang-inventur']")).toHaveCount(0);
  });

  test("der Filter bietet die Vorgangsart an und schreibt sie in die Adresse", async ({ page }) => {
    await journal(page, `q=${encodeURIComponent(ARTIKEL)}`);

    await klickeWennRuhig(page.getByRole("button", { name: "Filter", exact: true }));
    await waehlePille(page, "Vorgang", "Aussonderung");

    await expect(page).toHaveURL(/[?&]typ=aussondern(&|$)/);
    await expect(buchungen(page)).toHaveCount(1);
  });
});
