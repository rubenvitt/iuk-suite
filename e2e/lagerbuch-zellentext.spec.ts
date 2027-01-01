import { expect, test, type Page } from "@playwright/test";
import { devLogin } from "./fixtures";
import {
  E2E_ZELLENTEXT_ARTIKEL,
  E2E_ZELLENTEXT_KOMMENTAR,
  LAGERBUCH_ADMIN_GRUPPE,
  LAGERBUCH_HOST,
  lagerbuchUrl,
} from "./helpers/lagerbuch";

/**
 * DRK-372 — ein langer Kommentar steht ganz da und macht trotzdem nichts breiter.
 *
 * Nur ein echter Browser sieht es: die Zahlen entstehen aus Layout, und jsdom hat keins. Seit
 * IDA-538 ist das Journal eine Liste, der Kommentar steht in der Nebenzeile der Buchung.
 */
async function journal(page: Page): Promise<void> {
  const antwort = await page.goto(
    lagerbuchUrl(`/verwaltung/journal?q=${encodeURIComponent(E2E_ZELLENTEXT_ARTIKEL)}`),
  );
  expect(antwort?.status(), "Journal: HTTP").toBe(200);
  await page.waitForLoadState("networkidle");
}

test.describe("lagerbuch — langer Freitext (DRK-372)", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  for (const breite of [390, 1280]) {
    test(`bei ${breite}px bricht der Kommentar um und steht ganz da`, async ({ page }) => {
      await page.setViewportSize({ width: breite, height: 844 });
      await journal(page);
      const freitext = page.locator("[data-zeile='e2e-zellentext-buchung'] [title]");
      await expect(freitext).toHaveText(new RegExp(`${E2E_ZELLENTEXT_KOMMENTAR}$`));
      const mass = await freitext.evaluate((knoten) => {
        const kasten = (knoten.parentElement ?? knoten).getBoundingClientRect();
        return {
          rechts: kasten.right, hoehe: kasten.height, zeile: parseFloat(getComputedStyle(knoten).fontSize) * 1.5,
          sicht: document.documentElement.clientWidth, ueber: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          gekappt: knoten.parentElement!.scrollHeight > knoten.parentElement!.clientHeight + 1,
        };
      });
      expect(mass.ueber, "waagerechter Überlauf").toBeLessThanOrEqual(0);
      expect(mass.rechts).toBeLessThanOrEqual(mass.sicht);
      expect(mass.hoehe, "umgebrochen, nicht abgeschnitten").toBeGreaterThan(mass.zeile * 1.5);
      expect(mass.gekappt).toBe(false);
    });
  }

  test("`max-width` allein täte an einem Inline-Element nichts — deshalb bringt `Zellentext` sein `display` mit", async ({ page }) => {
    await journal(page);

    /*
     * ⚠️ DIESE PROBE PRÜFT DEN BROWSER, NICHT DIE SUITE, und sie steht hier mit
     * Absicht: auf ihr beruht die halbe Änderung. `files` deckelte seinen
     * Hinweis jahrelang mit `max-width: 32ch` an einem nackten `<span>` — die
     * Deklaration stand richtig da, und der Browser verwarf sie, weil
     * `max-width` nicht für nicht-ersetzte Inline-Elemente gilt (CSS 2.1
     * §10.4). In der Karte, wo dieselbe Klasse an einem `<p>` hängt, wirkte
     * sie; in der Tabelle nie. Ein stiller Fehlschlag dieser Art kommt wieder,
     * sobald jemand `display` aus `zellentext.module.css` für überflüssig hält.
     */
    const probe = await page.evaluate(() => {
      const bauen = (anzeige: string) => {
        /*
         * ⚠️ VERBORGEN WIRD DIE HÜLLE, NICHT DER SPAN. `position: absolute`
         * BLOCKIFIZIERT sein Element (CSS Display 3, §2.7) — ein `display:
         * inline` daran wird zu `block`, und `max-width` gilt dann sehr wohl.
         * Die Probe maß damit zweimal dasselbe und wäre rot geworden, ohne
         * dass an der Suite etwas falsch war. Gemessen in Chromium: mit
         * `position: absolute` am Span beide Male 311px, mit der Hülle 4352px
         * gegen 311px.
         *
         * `width: max-content` an der Hülle ist dieselbe Breitenfindung wie in
         * einer Tabelle mit `scroll.x: "max-content"` — gemessen wird also der
         * Beitrag des Spans zur Spaltenbreite, genau die Größe, um die es geht.
         */
        const huelle = document.createElement("div");
        huelle.style.cssText = "position:absolute;visibility:hidden;width:max-content";
        const knoten = document.createElement("span");
        knoten.style.display = anzeige;
        knoten.style.maxWidth = "40ch";
        knoten.textContent = "x ".repeat(400);
        huelle.appendChild(knoten);
        document.body.appendChild(huelle);
        const breite = huelle.getBoundingClientRect().width;
        huelle.remove();
        return breite;
      };
      return { inline: bauen("inline"), kasten: bauen("inline-block") };
    });

    expect(probe.kasten, "inline-block gehorcht max-width").toBeLessThan(480);
    expect(probe.inline, "inline ignoriert max-width").toBeGreaterThan(probe.kasten * 1.5);
  });
});
