import { expect, test } from "@playwright/test";
import { devLogin } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";

/*
 * DIE BELEGE, DIE TYPECHECK/BUILD/VITEST STRUKTURELL NICHT FUEHREN KOENNEN
 * (Task 9). Vier Luecken dieses Branches bleiben unter der Standardkette
 * gruen, weil kein Werkzeug darin echten Browser-Druck oder einen echten
 * HTTP-Abruf ausfuehrt. Die Aufzaehlung unten sind KEINE Nummern aus dem
 * Fallenkatalog von docs/design/README.md/CLAUDE.md — wo ein Test unten
 * tatsaechlich eine dort katalogisierte Falle mit absichert, steht das bei
 * ihm einzeln.
 *
 *  - Ikonen-Migration (heute Icons8, `core/ikonen`) — jsdom rendert das SVG, aber ein
 *    Bundle-Sprung durch ein mitgezogenes Barrel zeigt sich erst am
 *    Artefakt (Step 2 im Bericht), nicht in einem Testlauf. Kein Test
 *    dieser Datei deckt das ab.
 *  - Nav-Icons ueber core/shell — die tatsaechliche Zeichenzahl in der
 *    gerenderten Navigation ist nur per echtem DOM zu zaehlen, nicht durch
 *    eine Quelltext-Analyse der 16 nav.ts-Eintraege.
 *  - Die fuenf Kennzahlleisten (bz, geraete, geraete/[id], sauerstoff,
 *    vorlagen/[id]) — Original und Portierung teilen sich diesen Code, aber
 *    ob die BZ-Uebersicht ihn tatsaechlich rendert, ist erst am
 *    ausgelieferten Markup zu sehen.
 *  - Bildschirm-Chrome der Etikettenseite — jsdom wertet @media print nicht
 *    aus; nur `page.emulateMedia({ media: "print" })` sieht, ob
 *    `lb-nichtDrucken` tatsaechlich greift.
 *
 * Host, Admin-Gruppe und URLs kommen ausschliesslich aus
 * `e2e/helpers/lagerbuch.ts` (Festlegung H9) — dieselbe Quelle wie
 * `lagerbuch-etiketten.spec.ts`, kein zweites Literal fuer Host oder Gruppe.
 */
test.describe("Lagerbuch UX-Verbesserungen", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  /*
   * Das Bildschirm-Chrome der Etikettenseite (EtikettenChrome.tsx) traegt
   * `lb-nichtDrucken`, eine globale Klasse aus druck.css mit `!important`
   * unter @media print. Ein Vitest-Lauf (jsdom) kann nur pruefen, DASS die
   * Klasse gesetzt ist, nicht dass der Browser sie im Druckkontext auch
   * anwendet — das ist der eigentliche Zweck dieses Tests, und keine der
   * Fallen aus dem Katalog (1/3/6/7) beschreibt eine CSS-`!important`-Regel.
   *
   * Der echte Abruf deckt nebenbei mit ab, dass `etiketten/page.tsx` (Server
   * Component) tatsaechlich ohne antd und ohne Icon-Import auskommt
   * (etiketten/page.tsx:25-30, dort Fallen 1 und 7 benannt) — beides waere
   * sonst erst am HTTP 500 sichtbar, nicht in Vitest.
   */
  test("Etikettenbogen: Chrome am Bildschirm, unsichtbar im Druck", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/etiketten"));

    await expect(page.getByTestId("lb-chrome")).toBeVisible();
    await expect(page.getByTestId("lb-basis")).toBeVisible();

    /*
     * DIE SUITE-SHELL STEHT SEIT DRK-406 AM BILDSCHIRM MIT DABEI. Bis dahin
     * liess `(druck)/layout.tsx` sie ganz weg, und die Druckflaeche war ohne
     * Navigation — eine Sackgasse, aus der nur ein Textlink herausfuehrte.
     */
    await expect(page.getByTestId("suite-header")).toBeVisible();

    await page.emulateMedia({ media: "print" });
    await expect(page.getByTestId("lb-chrome")).toBeHidden();
    /*
     * ⚠️ UND DIE SHELL MUSS IM DRUCK VERSCHWINDEN — das ist die Bedingung, unter
     * der sie ueberhaupt dabei sein darf. Zwei Gruende, und der zweite ist der
     * teurere: die Kopfzeile stuende sonst auf dem Etikettenmaterial, UND ihr
     * `minHeight: 100dvh` erzeugte eine leere Folgeseite hinter dem Bogen.
     * Genau dieser zweite Ausfall ist der Grund, aus dem die Shell hier
     * jahrelang gar nicht erst stand (`(druck)/druck.css`, Kopfkommentar).
     *
     * ⚠️ `display: none` IST DABEI NICHT NUR KOSMETIK: was so wegfaellt, zaehlt
     * fuer Chromiums Seitengroessen-Entscheidung nicht mit (Falle 18 — gemischte
     * Seitengroessen in einem Dokument ergeben Letter fuer ALLES). Bliebe die
     * Kopfzeile stehen, kaemen die Ortskarten nebenan im falschen Format heraus.
     */
    await expect(page.getByTestId("suite-header")).toBeHidden();

    // Der Bogen selbst bleibt — er ist der Zweck der Seite.
    await expect(page.locator(".lb-etikettbogen")).toBeVisible();

    await page.emulateMedia({ media: "screen" });
  });

  /*
   * Die +/- Knoepfe je Zeile (InventurForm.tsx) sind neu in diesem Branch.
   * Reihenfolge erhoehen-dann-verringern ist bewusst gewaehlt: sie braucht
   * keine Annahme ueber den Startbestand der ersten Zeile — der
   * Verringern-Knopf ist erst NACH dem Erhoehen sicher aktiv (er ist
   * deaktiviert, solange der Wert bereits 0 ist).
   */
  test("Inventur: +/- veraendert den Wert und laesst ihn wieder buchbar zurueck", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/inventur"));
    /*
     * WARTEN, BIS DAS JAVASCRIPT DA IST — dieselbe Vorsichtsmaßnahme, die
     * `devLogin` in `fixtures.ts` mit derselben Begründung trifft. Die
     * +/-Knöpfe stehen im SSR-HTML und sind sofort anklickbar; ihr `onClick`
     * hängt aber am Client. Landet der Klick vorher, bleibt der Wert stehen
     * und `toHaveValue` läuft nach seinen 5 Sekunden ab — genau so in der CI
     * am 13.08.2026 gesehen (`14 × locator resolved to <input value="9">`),
     * während derselbe Commit im Rerun durchlief.
     */
    await page.waitForLoadState("networkidle");
    /*
     * NICHT `tbody tr` ungefiltert: antd's Table setzt als ERSTES `<tr>` im
     * `<tbody>` eine unsichtbare `ant-table-measure-row` (height:0, dient der
     * Spaltenbreitenmessung nach der Hydration) — `.first()` traf dort ins
     * Leere und liess `inputValue()` in den 90s-Timeout laufen, ohne dass ein
     * Selektorfehler sichtbar wurde. Echte Datenzeilen tragen `data-row-key`.
     */
    const ersteZeile = page.locator("tbody tr[data-row-key]").first();
    const feld = ersteZeile.locator("input[aria-label^='Ist-Bestand']");
    const vorher = await feld.inputValue();

    await ersteZeile.locator("button[aria-label*='erhöhen']").click();
    await expect(feld).toHaveValue(String(Number(vorher) + 1));

    await ersteZeile.locator("button[aria-label*='verringern']").click();
    await expect(feld).toHaveValue(vorher);
  });

  /*
   * Falle 6: `LAGERBUCH_NAV` (_lib/nav.ts) liegt bewusst OHNE "use client" in
   * _lib/, weil eine Server Component sie liest (_lib/nav.ts:4-5) — genau
   * die Falle, dass ein WERT aus einem "use client"-Modul dort als
   * Client-Referenz ankaeme, HTTP 500. Vitest kann das strukturell nicht
   * sehen; dieser Test ist der einzige echte HTTP-Abruf gegen `/verwaltung`
   * in dieser Datei und traegt deshalb die einzige `status()`-Zusicherung.
   *
   * Die Zeichenzahl selbst ist eine zweite, unabhaengige Zusicherung:
   * `LAGERBUCH_NAV` fuehrt exakt 16 Eintraege, jeder mit genau einem
   * Zeichen, und nur echtes DOM zaehlt sie richtig.
   *
   * GEFILTERT, UND DER GRUND HAT SICH GEAENDERT: hier stand
   * `data-testid="modulnav"`, mit der Begruendung, eine ZWEITE nav-Landmarke
   * (die Modulknopfreihe des App-Switchers, `aria-label="Module"`) wuerde
   * sonst mitgezaehlt. Diese Knopfreihe gibt es nicht mehr — der Modultitel
   * ist seit dem Navigations-Umbau selbst der Umschalter, und sein Panel
   * entsteht nur, wenn es offen ist. Gefiltert wird trotzdem, aus einem
   * anderen Grund: die Kopfzeile traegt Zeichen (Chevron, Menue, Theme), und
   * ein ungefiltertes `page.locator("svg")` zaehlte sie mit.
   *
   * `modulleiste` statt `modulnav`, weil das Lagerbuch seine Ziele seit den
   * Abschnitten als Seitenleiste fuehrt und nicht mehr als zweite Kopfzeile.
   * Die Zusage ist dieselbe geblieben, nur ihre Gestalt nicht.
   *
   * ⚠️ DIE ZAHL STEHT HIER BEWUSST AUSGESCHRIEBEN UND NICHT ALS
   * `LAGERBUCH_NAV.length`. Genau daran haengt die Aussage: waeren beide
   * dieselbe Quelle, ginge ein Eintrag OHNE Zeichen-Eintrag in `NAV_IKONEN`
   * durch — er rendert stillschweigend nichts, und die Zahl stimmte trotzdem.
   */
  test("Navigation traegt Zeichen und die Seite antwortet", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung"));
    expect(antwort?.status()).toBe(200);
    // 18 seit DRK-305: „Entnahme“ und „Check durchführen“ führen in den
    // Helfer-Ast und tragen eigene Zeichen (`pruefen`, `entnahme` in
    // `core/shell/navIkonen.tsx`). 19 seit DRK-312: „Ortsetiketten“ trägt mit
    // `ortsetiketten` (PiMapPinArea) ein eigenes — „Etiketten“ steht im selben
    // Abschnitt, und zwei gleiche Zeichen wären dort nicht auseinanderzuhalten.
    // 20 seit DRK-313 („Auffüllen“, `auffuellen`/PiHandArrowUp — die Spiegelung
    // von `entnahme`, die beiden stehen direkt übereinander) und 21 seit DRK-314
    // („Entnahmebox“, `entnahmebox`), jeweils aus demselben Grund: zwei Einträge
    // im selben Abschnitt mit demselben Zeichen sind in der Leiste nicht zu
    // unterscheiden. 22 seit IDA-261 („Statistik“, `statistik`), 23 seit IDA-298 („Mängel“, `maengel`), 24 seit IDA-441 („Fachpläne“, `fachplaene`), 25 seit IDA-450 („Bund-Lager“, `bundlager`), 26 seit IDA-479 („Verbrauch“, `verbrauch`), 27 seit IDA-485 („Zählung erfassen“, `zaehlung`).
    // Die Zahl steht in `_lib/nav.test.ts` ausgeschrieben; HIER wird geprüft,
    // dass jedes davon wirklich ein SVG rendert — ein unbekannter Schlüssel
    // rendert stillschweigend NICHTS (`NavIkone`), und genau das sähe kein
    // anderes Tor. Ein neuer Nav-Eintrag ohne Eintrag in `NAV_IKONEN` fällt
    // ausschließlich hier auf.
    // ⚠️ AUF `nav-link` EINGEGRENZT, seit die Leiste ab `NAV_LANG_AB_EINTRAEGEN`
    // selbst Zeichen traegt (Lupe im Filterfeld, ein Pfeil je Abschnitt, antds
    // Loeschkreuz). Ein nacktes `locator("svg")` zaehlte sie mit — und die Zahl
    // stimmte dann aus dem falschen Grund.
    await expect(
      page.getByTestId("modulleiste").getByTestId("nav-link").locator("svg"),
    ).toHaveCount(27, { timeout: 10_000 });
  });

  /*
   * Die BZ-Uebersicht (verwaltung/(arbeit)/bz/page.tsx) rendert die
   * Kennzahlleiste mit vier Kacheln. Zwei charakteristische Beschriftungen
   * genuegen als Nachweis, dass die Portierung dieselbe Leiste tatsaechlich
   * ausliefert statt nur im Unit-Test zu existieren. Keine Falle-Nummer:
   * bz/page.tsx zitiert selbst keine der docs/design/README-Fallen, und
   * keine passt hier eigenstaendig.
   */
  test("BZ-Uebersicht zeigt die Kennzahlleiste", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/bz"));
    await expect(page.getByText("Ø Akku-Lebensdauer")).toBeVisible();
    await expect(page.getByText("Überfällig / nie geprüft")).toBeVisible();
  });
});
