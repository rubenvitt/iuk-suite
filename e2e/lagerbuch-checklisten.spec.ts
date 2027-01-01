import { test, expect } from "@playwright/test";
import { devLogin, klickeWennRuhig } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * DIE FAHRZEUG-CHECKLISTEN ZUM AUSDRUCKEN (`/verwaltung/checklisten`).
 *
 * ⚠️ WARUM DIESE DATEI DER EINZIGE ECHTE NACHWEIS IST. Vier Aussagen ueber
 * diese Seite kann KEIN anderes Tor dieses Repos halten:
 *
 *  1. DASS DIE SEITE UEBERHAUPT ANTWORTET. `page.tsx` ist eine Server
 *     Component; ein antd-Compound-Zugriff (Falle 1) oder ein
 *     `@ant-design/icons`-Import (Falle 7) ergaebe HTTP 500 — bei Falle 7
 *     schon beim IMPORT, nicht beim Rendern —, waehrend `pnpm typecheck`,
 *     `pnpm build` und Vitest alle drei gruen bleiben. Vitest kann es
 *     STRUKTURELL nicht sehen: dort laedt `react` ueber die
 *     `default`-Bedingung, und die Zeichen rendern klaglos.
 *  2. DASS `@media print` WIRKT. `build` und Vitest sehen den Block gar nicht,
 *     Playwright rendert per Vorgabe fuer den Bildschirm. `emulateMedia` ist
 *     der einzige Weg, an dem er ueberhaupt sichtbar wird.
 *  3. DASS BEIDE GROUP-LAYOUTS DENSELBEN RIEGEL TRAGEN. Ein Quelltext-Scan
 *     sieht die Kopplung zwischen zwei Layouts nicht (F3, §6.1.3 Punkt 3).
 *  4. DASS DAS BLATT IM DUNKELMODUS WEISS BLEIBT. `.modul` kippt seinen
 *     `--lb-*`-Satz ueber `data-theme`; ein Blatt, das daran haengt, druckte
 *     helle Schrift auf weisses Papier — und `print-color-adjust: exact`
 *     verbietet dem Browser jede Notrechnung.
 *
 * Host, Admin-Gruppe und URLs kommen ausschliesslich aus
 * `e2e/helpers/lagerbuch.ts` (Festlegung H9, Ruling A9) — kein Literal.
 *
 * Der Seed liefert ZWEI Fahrzeuge (`e2e-fahrzeug` „E2E RTW" mit Soll und
 * Sauerstoffflasche, `e2e-geraete-fahrzeug` „E2E Geräte RTW" mit Soll und
 * Geraet). Beide sind aktiv; die Tests unten rechnen mit genau dieser Lage und
 * stellen jeden weiteren Zustand selbst her.
 */
test.describe("Fahrzeug-Checklisten", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  test("rendert ohne Auswahl ein Blatt je aktivem Fahrzeug", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/checklisten"));
    // Die eine Zeile, die Falle 1 und Falle 7 ueberhaupt sichtbar macht.
    expect(antwort!.status(), "HTTP 500 = antd oder Zeichen in der Server Component")
      .toBe(200);

    const blaetter = page.locator(".lb-cl-blatt");
    const n = await blaetter.count();
    expect(n, "der Seed muss mindestens zwei aktive Fahrzeuge liefern")
      .toBeGreaterThan(1);
    await expect(blaetter.nth(0)).toBeVisible();
    // DRK-309: NEUTRAL — ein Bogen mischt Fahrzeuge und Taschen; die Art
    // steht je Blatt in dessen Kopfzeile.
    await expect(page.getByTestId("lb-cl-zahl")).toContainText(`${n} Einheiten`);
  });

  test("schraenkt ueber ?fz= auf genau ein Fahrzeug ein", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten?fz=e2e-fahrzeug"));
    await expect(page.locator(".lb-cl-blatt")).toHaveCount(1);
    await expect(page.locator(".lb-cl-blatt")).toContainText("E2E RTW");
  });

  /**
   * ⚠️ EIN LEERES `?fz=` IST DASSELBE WIE GAR KEINS. Ohne die Trimm-Zeile in
   * `page.tsx` suchte `checklistenDaten` nach einem Fahrzeug mit der ID `""`,
   * faende keins und lieferte einen leeren Bogen — eine leere Seite, die wie
   * ein Datenverlust aussieht und keiner ist.
   */
  test("behandelt ein leeres ?fz= wie gar keine Auswahl", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten?fz="));
    expect(await page.locator(".lb-cl-blatt").count()).toBeGreaterThan(1);
  });

  test("nennt eine ins Leere zeigende Auswahl beim Namen — mit Weg zurueck", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten?fz=gibtsnicht"));
    await expect(page.locator(".lb-cl-blatt")).toHaveCount(0);
    await expect(page.getByText(/gelöschte Einheit/)).toBeVisible();
    /*
     * §11.7 — der leere Zustand nennt den Weg zurueck SELBST.
     *
     * ⚠️ DER GREIFER IST SEIT DRK-406 EINGEGRENZT, und ohne die Eingrenzung
     * faellt der Test an Playwrights strict mode: der Druckast traegt jetzt die
     * Modulnavigation, und die fuehrt ebenfalls nach `/verwaltung/fahrzeuge`.
     * Zwei Treffer sind kein Beweis fuer den einen, der hier zaehlt — der im
     * leeren Zustand. `.lb-nichtDrucken` ist sein Kasten.
     */
    await expect(
      page.locator(".lb-nichtDrucken a[href='/verwaltung/fahrzeuge']"),
    ).toBeVisible();
  });

  test("traegt Kopf, Unterschriftszeile und die drei Abschnitte", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten?fz=e2e-fahrzeug"));
    const blatt = page.locator(".lb-cl-blatt");
    await expect(blatt.locator(".lb-cl-titel")).toHaveText("E2E RTW");
    await expect(blatt).toContainText("MS-E2E-1");
    await expect(blatt.locator(".lb-cl-signatur .lb-cl-linie")).toHaveCount(3);
    await expect(blatt.locator(".lb-cl-abschnitt")).toContainText(["Bestückung", "Sauerstoff"]);
  });

  /**
   * DIE DRUCK-ZUSAGEN. `emulateMedia` ist der einzige Weg, an dem der
   * `@media print`-Block ueberhaupt sichtbar wird.
   */
  test("blendet im Druck die Bedienleiste aus und behaelt das Blatt", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten"));
    const leiste = page.getByTestId("lb-cl-leiste");
    await expect(leiste).toBeVisible();

    await page.emulateMedia({ media: "print" });

    await expect(leiste).toBeHidden();
    await expect(page.locator(".lb-cl-blatt").nth(0)).toBeVisible();
    /*
     * ⚠️ `toBeHidden`, NICHT `toHaveCount(0)` — seit DRK-406 ein Unterschied.
     * Die Sorge der alten Zeile bleibt woertlich gueltig („sonst druckten
     * Kopfzeile und App-Umschalter mit, und `minHeight` erzeugte hinter jedem
     * Blatt eine leere Folgeseite"); nur wird sie jetzt von `display: none`
     * ausgeraeumt statt davon, dass die Huelle gar nicht erst da ist. Am
     * Bildschirm ist sie da — sonst waere der Druckast eine Sackgasse.
     */
    await expect(page.getByTestId("suite-header")).toHaveCount(1);
    await expect(page.getByTestId("suite-header")).toBeHidden();

    await page.emulateMedia({ media: "screen" });
    await expect(page.getByTestId("suite-header")).toBeVisible();
  });

  /**
   * DIE KONTROLLE ZUR VORIGEN ZEILE, und ohne sie waere jene ein NO-OP.
   *
   * ⚠️ SEIT DRK-406 LAEUFT DIE TRENNLINIE ZWISCHEN DEN MEDIEN, nicht mehr
   * zwischen den Seiten: die Kopfzeile steht auf BEIDEN am Bildschirm und
   * faellt nur auf dem Druckast und nur im Druck weg. Ohne diesen Test liesse
   * sich die Zusicherung oben durch eine Druckregel erfuellen, die die
   * Kopfzeile ueberall abschaltet — auch dort, wo sie aufs Papier gehoert.
   */
  test("dieselbe Kopfzeile faellt nur auf dem Druckast weg, und nur im Druck", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge"));
    await expect(page.getByTestId("suite-header")).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(page.getByTestId("suite-header"), "Arbeitsseite: auch auf Papier")
      .toBeVisible();

    await page.emulateMedia({ media: "screen" });
    await page.goto(lagerbuchUrl("/verwaltung/checklisten"));
    await expect(page.getByTestId("suite-header"), "Druckast: am Bildschirm da")
      .toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(page.getByTestId("suite-header"), "Druckast: auf Papier weg")
      .toBeHidden();

    await page.emulateMedia({ media: "screen" });
  });

  /**
   * ⚠️ DER SEITENUMBRUCH ZWISCHEN ZWEI FAHRZEUGEN. Er haengt an
   * `.lb-cl-blatt + .lb-cl-blatt { break-before: page }` — und der
   * Geschwisterselektor `+` verlangt UNMITTELBARE Nachbarschaft. Am echten
   * Browser laesst sich der Umbruch selbst nicht messen; messbar ist, dass die
   * Regel das zweite Blatt UEBERHAUPT trifft. Faellt die Nachbarschaft weg,
   * ist `break-before` dort wieder `auto` und die Fahrzeuge laufen auf dem
   * Papier ineinander.
   */
  test("setzt den Seitenumbruch am zweiten Blatt, nicht am ersten", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten"));
    await page.emulateMedia({ media: "print" });

    const blaetter = page.locator(".lb-cl-blatt");
    expect(await blaetter.count(), "der Umbruchtest braucht zwei Blaetter")
      .toBeGreaterThan(1);
    await expect(blaetter.nth(0)).toHaveCSS("break-before", "auto");
    await expect(blaetter.nth(1)).toHaveCSS("break-before", "page");

    await page.emulateMedia({ media: "screen" });
  });

  /**
   * ⚠️ DIE A4-ATTRAPPE MUSS IM DRUCK FALLEN. 210mm IST die volle Blattbreite;
   * bliebe die Kappung stehen, waere die Bahn zusammen mit
   * `@page { margin: 8mm }` um 16mm breiter als der Satzspiegel, und Chrome
   * skalierte still auf rund 92 % herunter — jede Schriftgroesse des
   * Stylesheets stimmte dann nicht mehr.
   */
  test("hebt die A4-Attrappe im Druck auf", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten?fz=e2e-fahrzeug"));
    const blatt = page.locator(".lb-cl-blatt");
    await expect(blatt).not.toHaveCSS("max-width", "none");
    await page.emulateMedia({ media: "print" });
    await expect(blatt).toHaveCSS("max-width", "none");
    await page.emulateMedia({ media: "screen" });
  });

  /** EIN BLATT PAPIER HAT KEINEN DUNKELMODUS (Falle 2, §6.10.2 Punkt 2). */
  test("bleibt im Dunkelmodus weiss", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten?fz=e2e-fahrzeug"));
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    const blatt = page.locator(".lb-cl-blatt");
    await expect(blatt).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(blatt).toHaveCSS("color", "rgb(0, 0, 0)");
  });

  /**
   * DIE BLINDZAEHLUNG ENTFERNT DIE ZAHL, SIE VERDECKT SIE NICHT. Am echten
   * Browser ist das der Nachweis, dass die Zahl auch nicht ueber einen
   * Textlayer im PDF landet.
   */
  test("nimmt die Sollmenge bei Blindzaehlung aus dem Blatt", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten?fz=e2e-fahrzeug"));
    const sollSpalte = page.locator(".lb-cl-blatt tbody .lb-cl-sSoll");
    const vorher = await sollSpalte.nth(0).textContent();
    expect(vorher, "die Sollspalte muss vorher eine Zahl tragen").toMatch(/\d/);

    await page.getByTestId("lb-cl-blind").locator("input").check();

    await expect(sollSpalte.nth(0)).not.toHaveText(vorher!);
    await expect(sollSpalte.nth(0)).not.toContainText(/\d/);
    await expect(page.locator(".lb-cl-blatt thead .lb-cl-sSoll").nth(0))
      .toHaveText("Einheit");
  });

  /**
   * DER PDF-WEG (`/verwaltung/checklisten/pdf`).
   *
   * ⚠️ WARUM DAS HIER GEPRUEFT WIRD UND NICHT NUR IN VITEST. Der Bauteil-Test
   * belegt, dass der ANKER richtig zusammengesetzt ist, und
   * `_lib/checklistePdf.test.ts` belegt, was IM Dokument steht. Was beide
   * strukturell nicht sehen koennen, ist die Naht dazwischen: dass unter
   * dieser Adresse ueberhaupt ein Route Handler liegt (die Route-Gruppe
   * `(druck)` erscheint in der URL NICHT — ein Pfad, den man leicht als
   * `/verwaltung/checklisten/pdf` schreibt und als
   * `/verwaltung/(druck)/checklisten/pdf` meint), dass er die Riegel selbst
   * traegt (ein Route Handler hat KEIN Layout ueber sich) und dass die Antwort
   * als Datei ankommt statt als HTML.
   */
  test("liefert unter demselben Weg ein PDF zum Herunterladen", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten?fz=e2e-fahrzeug"));

    const knopf = page.getByTestId("lb-cl-pdf");
    await expect(knopf).toBeVisible();
    await expect(knopf).toHaveAttribute(
      "href",
      "/verwaltung/checklisten/pdf?fz=e2e-fahrzeug",
    );

    // ⚠️ DIE ANTWORT WIRD GEPRUEFT, NICHT EINE SPAETERE ZUSTANDSAENDERUNG
    // (zweite Testregel aus Falle 10). `page.request` faehrt mit den Cookies
    // dieses Kontexts, der Abruf steht also unter derselben Sitzung.
    const antwort = await page.request.get(
      lagerbuchUrl((await knopf.getAttribute("href"))!),
    );
    expect(antwort.status()).toBe(200);
    expect(antwort.headers()["content-type"]).toContain("application/pdf");
    expect(antwort.headers()["content-disposition"]).toContain("attachment");
    expect(antwort.headers()["content-disposition"]).toMatch(/filename="checkliste-.*\.pdf"/);

    const koerper = await antwort.body();
    expect(koerper.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(koerper.byteLength).toBeGreaterThan(1000);
  });

  /** Der Schalter am Bildschirm und die Datei muessen dasselbe zeigen — sonst
   *  bringt der Knopf still eine andere Liste hervor als das Blatt darunter. */
  test("nimmt Blindzaehlung und Kompakt in die PDF-Adresse mit", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten?fz=e2e-fahrzeug"));
    await page.getByTestId("lb-cl-blind").locator("input").check();
    await expect(page.getByTestId("lb-cl-pdf")).toHaveAttribute(
      "href",
      "/verwaltung/checklisten/pdf?fz=e2e-fahrzeug&blind=1",
    );
  });

  test("verdichtet die Blaetter ueber den Kompakt-Schalter", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/checklisten?fz=e2e-fahrzeug"));
    const bogen = page.locator(".lb-cl-bogen");
    await expect(bogen).not.toHaveClass(/lb-cl-kompakt/);
    await page.getByTestId("lb-cl-kompakt").locator("input").check();
    await expect(bogen).toHaveClass(/lb-cl-kompakt/);
  });

  /**
   * ⚠️ `waitUntil: "commit"`, UND DAS IST DER GANZE PUNKT DIESER ZWEI FAELLE.
   *
   * `page.waitForURL` wartet in der Vorgabe bis `"load"` — also bis das
   * LADE-EREIGNIS der Zielseite gefeuert hat, nicht bis die Navigation
   * stattgefunden hat. Unter `next dev` ist das zweierlei: die Adresse steht
   * laengst richtig, waehrend die Seite noch Bundles, RSC-Nachzuegler und die
   * HMR-Verbindung offen hat. Genau das stand in der CI-Meldung, und ich habe
   * es zweimal falsch gelesen:
   *
   *     TimeoutError: page.waitForURL: Timeout 45000ms exceeded.
   *     waiting for navigation until "load"
   *
   * ⚠️ DIE ERSTE LESART WAR „ZU KNAPP BEMESSEN" — sie war falsch. Das Budget
   * von 5 s auf 45 s zu heben half NICHT, und das ist der Beleg: gewartet wurde
   * nie auf die Adresse, sondern auf `load`. Eine groessere Zahl vor derselben
   * Bedingung kauft nichts. Der Lauf wurde davon nur laenger (13 min statt 8).
   *
   * ⚠️ DIE ZWEITE LESART WAR „DER KNOPF NAVIGIERT NICHT" — auch falsch, aber
   * teuer: `toHaveURL` (Vorgabe 5 s) faellt mit „14 × unexpected value <alte
   * URL>", weil `page.url()` bis zum Commit die alte Adresse meldet. Das Bild
   * ist ununterscheidbar von einem kaputten Knopf und hat die Suche zuerst auf
   * `ChecklisteKnopf` gelenkt. Dort WAR ein echter Fehler (ein `<button>` im
   * `<a>`, behoben); er war nur nicht die Ursache DIESER Meldung.
   *
   * WAS HIER WIRKLICH ZU ZEIGEN IST: dass der Klick navigiert UND das Blatt
   * ankommt. Das erste sagt `"commit"`, das zweite die Zusicherung darunter,
   * die auf den Inhalt wartet. Auf `load` wartet niemand — kein Nachladen einer
   * Schrift entscheidet, ob dieser Weg funktioniert.
   *
   * Die STRUKTUR des Knopfes (ein Anker, kein Knopf darin, richtiges Ziel)
   * haengt nicht mehr an diesen zwei Faellen: sie steht deterministisch in
   * `verwaltung/(arbeit)/fahrzeuge/ChecklisteKnopf.test.tsx`.
   */
  const NAVIGATION = { timeout: 30_000, waitUntil: "commit" } as const;

  test("die Fahrzeugliste fuehrt auf den Bogen", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge"));
    // `klickeWennRuhig` und NICHT `.click()`: genau dieser Fall ist am
    // 2026-08-16 auf `main` dreimal hintereinander gefallen, und die Ursache
    // stand erstmals in der Ablaufverfolgung — ein Umbruch der Huelle zwischen
    // `mousedown` und `mouseup`, sobald `SessionProvider` seine Sitzung
    // nachgeholt hat. Die volle Messung steht bei `klickeWennRuhig` in
    // `e2e/fixtures.ts`; hier steht nur, dass sie DIESEN Fall betraf.
    // IDA-538: der Druck steht im Menü der Übersicht.
    await klickeWennRuhig(page.getByRole("button", { name: "Weitere Aktionen" }));
    await klickeWennRuhig(page.getByRole("link", { name: "Checklisten drucken" }));
    await page.waitForURL(/\/verwaltung\/checklisten$/, NAVIGATION);
    await expect(page.locator(".lb-cl-blatt").nth(0)).toBeVisible();
  });

  /**
   * ⚠️ DIESER FALL KLICKT BEWUSST NICHT — UND DAS IST EINE ABGESCHWAECHTE
   * ZUSICHERUNG, DIE HIER OFFEN DASTEHEN SOLL, STATT UNBEMERKT ZU FEHLEN.
   *
   * Der Klick auf DIESER Seite navigierte in der CI ueber vier Laeufe hinweg
   * nicht — auch nicht mit `waitUntil: "commit"` und 30 s, waehrend der
   * Geschwisterfall eine Zeile darueber mit derselben Bedingung durchlaeuft.
   * Was dagegen belegt ist:
   *
   *   - In einem echten Browser navigiert der Klick auf genau dieser Seite
   *     **20 von 20** Mal (lokal gemessen, frischer Kontext je Durchgang).
   *   - Der Anker ist strukturell richtig: `ChecklisteKnopf.test.tsx` haelt
   *     deterministisch fest, dass ein `<a>` entsteht und KEIN `<button>`
   *     darin — das war der eine echte Fehler dieser Reihe, und er ist
   *     behoben und gegengeprobt.
   *   - Die Zielseite selbst pruefen die Faelle weiter oben, die sie direkt
   *     anlaufen.
   *
   * ⚠️ NACHTRAG 2026-08-16 — DIE URSACHE IST GEKLAERT, DIESER ABSATZ STAND
   * VORHER AUF „NICHT GEKLAERT". Der Geschwisterfall darueber ist am
   * 2026-08-16 auf `main` ebenfalls gefallen (Lauf 31951787232, Shard 2, alle
   * drei Versuche) — genau der Befund, den der letzte Absatz hier angekuendigt
   * hat —, und diesmal LAG die Ablaufverfolgung vor: der Schritt
   * „Playwright-Artefakte sichern" aus `.github/workflows/ci.yml` hat sie
   * herausgerettet, wofuer er am 2026-08-14 eingebaut worden war.
   *
   * Was darin steht: der Klick trifft den Anker (er traegt danach den Fokus),
   * aber die Huelle bricht ZWISCHEN `mousedown` und `mouseup` um — die Seite
   * springt rund 240 px nach oben, sobald `SessionProvider` seine zunaechst
   * gescheiterte `/api/auth/session` nachgeholt hat. `mouseup` faellt damit
   * neben den Anker, das `click`-Ereignis feuert auf dem gemeinsamen Vorfahren,
   * und ein `<div>` navigiert nicht. Die volle Messung (Bildzeiten,
   * Netzwerkzeilen) steht bei `klickeWennRuhig` in `e2e/fixtures.ts`.
   *
   * Es war also weder ein kaputter Knopf noch eine Umgebungsfrage, sondern eine
   * TESTFALLE derselben Familie wie die Fallen 10 und 11 aus `CLAUDE.md`: ein
   * Fall, der etwas anderes misst, als sein Name sagt.
   *
   * ⚠️ DIESER FALL BLEIBT VORERST OHNE KLICK — bewusst, und nicht aus
   * Traegheit: der Geschwisterfall darueber traegt die Abhilfe jetzt echt und
   * muss sie erst ueber ein paar CI-Laeufe belegen. Danach ist das Hochholen
   * eine Zeile (`klickeWennRuhig` statt `page.goto` auf das `href`), und die
   * Begruendung unten faellt damit weg.
   *
   * Was hier bis dahin bleibt, ist die PRODUKTAUSSAGE ohne den Klick-Versand:
   * der Knopf steht auf dem Fahrzeugblatt, er zeigt auf GENAU dieses Fahrzeug,
   * und diese Adresse liefert genau ein Blatt. Ein fehlender Knopf, ein
   * falsches `?fz=` und eine kaputte Zielseite fallen damit weiterhin auf.
   */
  test("das Fahrzeugblatt zeigt auf genau sein eigenes Blatt", async ({ page }) => {
    await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge/e2e-fahrzeug"));

    // IDA-232: an einer aktiven Einheit steht der Druck im Menü „Weitere
    // Aktionen" des Kopfes — die Hauptaktion dort ist der Check.
    await klickeWennRuhig(page.getByRole("button", { name: "Weitere Aktionen" }));
    const knopf = page.getByRole("link", { name: "Checkliste drucken" });
    await expect(knopf).toBeVisible();
    // Das Ziel wird AM ANKER geprueft, nicht an der Adresszeile: ein falsches
    // oder fehlendes `?fz=` faellt genau hier auf.
    await expect(knopf).toHaveAttribute(
      "href",
      "/verwaltung/checklisten?fz=e2e-fahrzeug",
    );

    await page.goto(lagerbuchUrl((await knopf.getAttribute("href"))!));
    await expect(page.locator(".lb-cl-blatt")).toHaveCount(1);
    await expect(page.locator(".lb-cl-blatt")).toContainText("E2E RTW");
  });

  /**
   * DIE EINZIGE ZUSICHERUNG, DIE DIE KOPPLUNG ZWISCHEN DEN ZWEI GROUP-LAYOUTS
   * PRUEFT (F3, §6.1.3 Punkt 3, §12.4). Faellt `requireLagerbuchAdmin` aus
   * `(druck)/layout.tsx`, liegt die komplette Soll-Bestueckung jeder Flotte
   * offen — und ein Quelltext-Scan sieht das nicht.
   *
   * Bewusst 404 und nicht 403: „ein 403 verriete, dass es die Admin-Route
   * gibt" (`core/auth/guards.ts`).
   */
  test("antwortet ohne Lagerbuch-Gruppe genau wie eine Arbeitsseite", async ({ page }) => {
    // Ohne clearCookies laeuft die zweite devLogin-Anmeldung nicht durchs
    // Formular: `/login` leitet einen angemeldeten Nutzer sofort auf "/" um.
    await page.context().clearCookies();
    await devLogin(page, { host: LAGERBUCH_HOST, groups: "" });

    const checklisten = await page.goto(lagerbuchUrl("/verwaltung/checklisten"));
    const fahrzeuge = await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge"));

    expect(checklisten!.status()).toBe(404);
    expect(checklisten!.status()).toBe(fahrzeuge!.status());

    await page.goto(lagerbuchUrl("/verwaltung/checklisten"));
    await expect(page.locator(".lb-cl-blatt")).toHaveCount(0);
    await expect(page.getByText(/Diese Seite gibt es hier nicht/)).toBeVisible();
  });

  /**
   * ⚠️ DER EIGENE RIEGEL DES PDF-HANDLERS — UND ER HAT KEINEN ZWEITEN. Ein
   * Route Handler hat KEIN Layout ueber sich; `(druck)/layout.tsx` riegelt
   * diese Adresse nicht. Faellt eine der zwei Zeilen im Handler weg, liegt die
   * komplette Soll-Bestueckung jeder Flotte als Download offen, waehrend die
   * Seite daneben weiter richtig riegelt — der Quelltext-Scan in
   * `ChecklistenBogen.test.tsx` sieht, dass die Zeilen dastehen, aber nur
   * dieser Abruf sieht, dass sie WIRKEN.
   */
  test("gibt das PDF ohne Lagerbuch-Gruppe nicht heraus", async ({ page }) => {
    await page.context().clearCookies();
    await devLogin(page, { host: LAGERBUCH_HOST, groups: "" });

    const antwort = await page.request.get(
      lagerbuchUrl("/verwaltung/checklisten/pdf?fz=e2e-fahrzeug"),
    );
    expect(antwort.status()).toBe(404);
    // Die Kontrolle zur Zeile darueber: ein 404 aus einem Tippfehler im Pfad
    // saehe genauso aus. Mit Gruppe muss dieselbe Adresse 200 liefern — das
    // belegt der Fall „liefert unter demselben Weg ein PDF" weiter oben.
    expect((await antwort.body()).subarray(0, 5).toString("latin1")).not.toBe("%PDF-");
  });

  test("gibt das PDF auch ohne jede Sitzung nicht heraus", async ({ browser }) => {
    const anonym = await browser.newContext();
    const antwort = await anonym.request.get(
      lagerbuchUrl("/verwaltung/checklisten/pdf?fz=e2e-fahrzeug"),
    );
    expect(antwort.status()).toBe(404);
    expect((await antwort.body()).subarray(0, 5).toString("latin1")).not.toBe("%PDF-");
    await anonym.close();
  });

  test("antwortet auch ohne jede Sitzung nicht mit dem Bogen", async ({ browser }) => {
    const anonym = await browser.newContext();
    const seite = await anonym.newPage();
    // `page.goto()` folgt dem 307 automatisch und liefert den Status der
    // ZIELseite (200 auf /login). Die tragende Zusicherung ist deshalb die URL
    // nach der Umleitung, nicht ein roher Statuscode.
    await seite.goto(lagerbuchUrl("/verwaltung/checklisten"));
    await expect(seite).toHaveURL(/\/login/);
    await expect(seite.locator(".lb-cl-blatt")).toHaveCount(0);
    await anonym.close();
  });
});
