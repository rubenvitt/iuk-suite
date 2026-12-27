import { expect, test } from "@playwright/test";
import { devLogin, klickeWennRuhig, oeffneMenue, warteAufGestreamteInhalte, warteAufSpaltenaufteilung } from "./fixtures";
import {
  LAGERBUCH_ADMIN_GRUPPE,
  LAGERBUCH_HOST,
  lagerbuchUrl,
} from "./helpers/lagerbuch";

/**
 * Browserverträge der Modulnavigation, die jsdom nicht beobachten kann.
 *
 * FIX-RUNDE 1 (2026-08-13): von `modulnav` auf `modulleiste` umgezogen. Seit
 * Task 3 dieses Plans (`496de16`) vergibt `LAGERBUCH_NAV` `abschnitt`-Felder,
 * `SuiteHeader.tsx` rendert die zweite Kopfzeile (`modulnav`) deshalb für
 * dieses Modul nicht mehr — die Navigation steht seitdem als Seitenleiste
 * (`modulleiste`) im `Sider` von `FullShell`. Die Zusagen selbst gelten
 * unverändert weiter, nur ihre Gestalt hat gewechselt: von einer waagerechten
 * Zeile zu einer senkrechten Leiste. Zwei Tests wechseln deshalb die Achse
 * (Breiten- zu Höhenüberlauf), einer bekommt zusätzlich eine
 * Nicht-Vakuitäts-Reparatur.
 */
/*
 * „MARKIERT AUF EINER DETAILSEITE GAR NICHTS" KLICKT SEIT 2026-08-28 MIT
 * `klickeWennRuhig` — UND DAS IST GEMESSEN, NICHT VERMUTET.
 *
 * Die Zeile fiel dreimal (`main` 31960413191 am 13.08., davor am 12.08., zuletzt
 * PR #83, Lauf 33188325209, Shard 5 — dort in allen drei Versuchen), immer mit
 * demselben Bild: `toHaveURL(/geraete\/[^/]+$/)` pollt 30 s die alte Adresse.
 * Hier stand bis dahin „bewusst NICHT auf `klickeWennRuhig` umgestellt", weil
 * zwei Ursachen infrage kamen und nur eine Ablaufverfolgung des ROTEN Versuchs
 * sie trennt (`trace: "on-first-retry"` zeichnet erst den zweiten, meist
 * gruenen auf). Dafuer trug diese Datei vier Wochen lang
 * `test.use({ trace: "retain-on-failure" })`. Der Lauf 33188325209 hat sie
 * geliefert, und sie entscheidet fuer Falle 12 (CLAUDE.md):
 *
 *   - Netzwerkteil: fuer `/verwaltung/geraete/e2e-geraet` steht KEIN Aufruf —
 *     weder Dokument noch RSC. Uebersetzungslatenz (Ursache a) scheidet damit
 *     aus; bei ihr staende der Aufruf da und wartete nur.
 *   - Zeitachse: `click` 57445–57704 ms; die ersten `/api/auth/session`-
 *     Antworten treffen um 57669 ms ein — mitten im Klick.
 *   - Bildzeiten: bei 57539 ms (Klick laeuft) steht die Seitenleiste noch
 *     als schmaler Platzhalter, der Anker „E2E Spineboard" bei (55, 392). Bei
 *     57694 ms ist die Sitzung da, die Leiste voll ausgeklappt, der Inhalt
 *     ~150 px nach rechts und ~115 px nach oben geruckt — und unter dem
 *     urspruenglichen Klickpunkt liegt jetzt der Leisteneintrag „Checks", der
 *     im Bild den Hover traegt. `mousedown` traf den Anker, `mouseup` traf
 *     „Checks", `click` feuerte auf dem gemeinsamen Vorfahren. Nichts
 *     navigiert, und deshalb traegt danach auch KEIN Element den Fokus —
 *     genau die Beobachtung, die frueher gegen Falle 12 zu sprechen schien.
 *
 * Die Aufzeichnung auf Dateiebene ist mit der Entscheidung wieder entfallen:
 * sie kostete in jedem Lauf Zeit und Platz und hatte genau diesen einen Zweck.
 * Wer die Bilder nachsehen will: Artefakt `playwright-artefakte-shard-5` des
 * genannten Laufs, `trace.zip` des ersten Versuchs, Bilder 57539 und 57694.
 */


test.describe("lagerbuch — Modulnavigation", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  test("markiert genau einen Eintrag auf /verwaltung/artikel", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(lagerbuchUrl("/verwaltung/artikel"));
    const markiert = page.getByTestId("modulleiste").locator("a[aria-current]");
    await expect(markiert).toHaveCount(1);
    await expect(markiert).toHaveText("Artikel");
  });

  test("markiert die Übersicht auf /verwaltung", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(lagerbuchUrl("/verwaltung"));
    const markiert = page.getByTestId("modulleiste").locator("a[aria-current]");
    await expect(markiert).toHaveCount(1);
    await expect(markiert).toHaveText("Übersicht");
  });

  test("markiert auf einer Detailseite den Elterneintrag als Abschnitt (IDA-392)", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(lagerbuchUrl("/verwaltung/geraete"));
    const leiste = page.getByTestId("modulleiste");
    // Gegenprobe (Fix-Runde 1): die Leiste trägt hier tatsächlich den Link
    // „Geräte" — seit IDA-392 markiert ihn die Detailseite darunter als
    // Abschnitt (`aria-current="true"`, nicht `"page"`).
    await expect(leiste.getByRole("link", { name: "Geräte" })).toBeVisible();

    // `klickeWennRuhig` statt `.click()`: Falle 12, Messung im Dateikopf.
    await klickeWennRuhig(page.getByRole("link", { name: "E2E Spineboard" }));
    /*
     * EIGENES ZEITBUDGET, und der Grund steht in `playwright.config.ts` an
     * `retries`: `next dev` übersetzt die Zielroute beim ERSTEN Aufruf. Der
     * Test hat dafür 90 s, diese Zusicherung aber nur Playwrights Vorgabe von
     * 5 s — unter Last läuft sie ab, während die Navigation noch arbeitet, und
     * pollt so lange die alte Adresse. Genau dieser Fall wurde am 12.08.2026
     * gemessen (13 Pollversuche, unveränderter Rerun grün).
     *
     * Die Zahl deckt die Übersetzung ab und bleibt deutlich unter dem
     * Test-Timeout: ein echter Navigationsfehler fällt weiterhin auf, nur eben
     * nach 30 s statt nach 5.
     */
    await expect(page).toHaveURL(/\/verwaltung\/geraete\/[^/]+$/, { timeout: 30_000 });
    await expect(leiste.locator("a[aria-current]")).toHaveCount(1);
    await expect(leiste.locator('a[aria-current="true"]')).toHaveText("Geräte");
    /*
     * DAS LANDMARK HEISST „Zurück", NICHT MEHR „Brotkrume" (Fix-Runde 2,
     * 2026-08-14) — und das ist die einzige Änderung an dieser Zusicherung.
     *
     * GEMESSEN, nicht erschlossen: Playwrights `ariaSnapshot` dieser Seite
     * (`test-results/…/error-context.md` des roten Laufs) zeigt unter `main`
     * genau einen Rückweg, und zwar
     *   `navigation "Zurück"` → `link "Geräte"` → `/url: /verwaltung/geraete`.
     * Das Landmark ist also weder verschwunden noch namenlos geworden; es
     * heißt anders.
     *
     * Der Grund steht ausgeschrieben in `core/shell/Seitenkopf.tsx`: die
     * Detailseiten sind vom modul-eigenen `lagerbuch/_ui/Brotkrume.tsx` auf den
     * gemeinsamen `Seitenkopf` umgestellt, und der benennt sein Landmark
     * bewusst „Zurück" — beide Fassungen rendern genau EINEN Link, „Brotkrume"
     * wäre für eine einstufige Rückkehr der falsche Name. Die Zusage dieser
     * Zeile („die Detailseite ist keine Sackgasse, der Weg zurück ist ein
     * benanntes Sprungziel") gilt unverändert.
     *
     * ZWEITE ZEILE STATT NUR UMBENENNUNG: `toBeVisible()` allein beweist nur,
     * dass IRGENDEIN so benanntes Landmark da ist. Erst das Ziel darin macht
     * daraus die Aussage, die der Test führen will — zurück zur Liste, von der
     * dieser Test hergekommen ist.
     */
    const rueckweg = page.getByRole("navigation", { name: "Zurück" });
    await expect(rueckweg).toBeVisible();
    await expect(rueckweg.getByRole("link", { name: "Geräte" })).toHaveAttribute(
      "href",
      "/verwaltung/geraete",
    );
  });

  test("neunzehn Einträge in der Leiste schieben die Seite nicht seitwärts — sie fängt ihren Überlauf senkrecht ab", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(lagerbuchUrl("/verwaltung/artikel"));
    const leiste = page.getByTestId("modulleiste");
    await expect(leiste).toBeVisible();
    // 18 seit DRK-305 („Entnahme“, „Check durchführen“), 19 seit DRK-312
    // („Ortsetiketten“), 20 seit DRK-313 („Auffüllen“), 21 seit DRK-314
    // („Entnahmebox“), 22 seit IDA-261 („Statistik“), 23 seit IDA-298 („Mängel“), 24 seit IDA-441 („Fachpläne“), 25 seit IDA-450 („Bund-Lager“), 26 seit IDA-479 („Verbrauch“), 27 seit IDA-485 („Zählung erfassen“). Die Zusage dieses Tests hängt NICHT an der Zahl, sondern
    // am Satz darunter: mehr Einträge machen die Marge größer, nicht kleiner —
    // deshalb ist ein neuer Eintrag hier eine Zahl im Diff und kein Befund.
    await expect(leiste.locator("a")).toHaveCount(27); await warteAufSpaltenaufteilung(page);

    const masse = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(masse.scroll).toBe(masse.client);

    /*
     * ACHSENWECHSEL (Fix-Runde 1). Die fünfzehn Einträge standen bis Task 3
     * als waagerechte Zeile (`modulnav`) und brachen die Seite seitwärts um,
     * wenn sie nicht in sich selbst überliefen — der alte Test maß das bei
     * 1280px (passt) und 900px (überläuft) auf der Breitenachse. Als
     * Seitenleiste ist die Zusage dieselbe — die Navigation bringt die Seite
     * nicht zum Scrollen —, nur der Container fängt seinen Überlauf jetzt
     * senkrecht ab. Seit dem Menue (IDA-347, Etappe 2) ist der Scroller die
     * Ebene der Seiten (`.ebene` in `menue.module.css`, `overflow-y: auto`,
     * unmittelbarer Elternknoten von `modulleiste`) in einer fensterhohen
     * Leiste (`.kopf`, `100dvh`).
     *
     * GEMESSEN, nicht angenommen (Fix-Runde 1, vor Aufgabe 9s sechzehntem
     * Eintrag „Lagerorte“): zwanzig Zeilen (damals fünfzehn 56px-Links plus
     * fünf Überschriften, siehe `nav.ts`) ergaben eine Inhaltshöhe von
     * 1116px (`aside.scrollHeight`, in einem Wegwerf-Testlauf gemessen).
     * Das überschritt `100vh - 64px` schon bei 800px Viewporthöhe
     * (736px Innenraum) — der Überlauf stand bei jeder realistischen
     * Desktop-Höhe, nicht erst ab einer knappen Grenze. Mit dem sechzehnten
     * Eintrag sind es einundzwanzig Zeilen, also NUR MEHR Inhaltshöhe als
     * die gemessenen 1116px — die Marge wächst, sie schrumpft nicht, und
     * der Nachweis unten (`scrollHeight > clientHeight`) prüft den Überlauf
     * ohnehin am tatsächlichen DOM, nicht an dieser Zahl. 900px Breite
     * bleibt trotzdem der richtige zweite Messpunkt: dieselbe Breite wie im
     * alten Test, als Gegenprobe gegen eine breitenabhängige Regression.
     */
    await page.setViewportSize({ width: 900, height: 720 });
    await expect(leiste).toBeVisible(); await warteAufSpaltenaufteilung(page);
    const ueberlaeuft = await leiste.evaluate((element) => {
      const ebene = element.parentElement!;
      return ebene.scrollHeight > ebene.clientHeight;
    });
    expect(ueberlaeuft).toBe(true);
    const lastMasse = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(lastMasse.scroll).toBe(lastMasse.client);
  });

  test("der Container scrollt beim Fokussieren zum letzten Link", async ({ page }) => {
    /*
     * ACHSENWECHSEL (Fix-Runde 1). Dieselbe Breite wie im alten Test
     * (900x720, Desktop, die Leiste ist sichtbar), aber tragend ist jetzt die
     * Höhe: bei 720px Viewporthöhe überläuft die Leiste senkrecht (gemessen
     * im vorigen Test: 1116px Inhalt gegen 656px Innenraum bei dieser
     * Fenstergröße), nicht mehr waagerecht.
     */
    await page.setViewportSize({ width: 900, height: 720 });
    await page.goto(lagerbuchUrl("/verwaltung"));
    const nav = page.getByTestId("modulleiste");
    const ueberlaeuft = await nav.evaluate((element) => {
      const ebene = element.parentElement!;
      return ebene.scrollHeight > ebene.clientHeight;
    });
    expect(ueberlaeuft).toBe(true);
    const letzter = nav.getByRole("link", { name: "Import" });
    await letzter.focus();
    await expect(letzter).toBeFocused();
    const scrollTop = await nav.evaluate((element) => element.parentElement!.scrollTop);
    expect(scrollTop).toBeGreaterThan(0);
  });

  test("bei 390px ist die Leiste unsichtbar und die Ziele stehen im Drawer", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(lagerbuchUrl("/verwaltung/artikel"));
    const leiste = page.getByTestId("modulleiste");
    /*
     * NICHT-VAKUÄRE GEGENPROBE (Fix-Runde 1). `toBeHidden()` ist in
     * Playwright auch dann wahr, wenn der Knoten gar nicht existiert. Im
     * Code nachgesehen (`Navigator.tsx`, `menue.module.css`): die
     * Seitenleiste wird unabhängig von der Fensterbreite gerendert —
     * nur `.nurDesktop` trägt `display: none` unterhalb von 768px. Die Leiste
     * steht also im DOM und wird ausschließlich per CSS unsichtbar gemacht.
     * `toHaveCount(1)` davor beweist das, bevor `toBeHidden()` etwas über die
     * Sichtbarkeit sagt.
     */
    await expect(leiste).toHaveCount(1);
    await expect(leiste).toBeHidden();
    const blatt = await oeffneMenue(page);
    await expect(blatt.getByRole("link", { name: "Journal" })).toBeVisible();
  });
});

/**
 * NACHFOLGER von `lagerbuch/e2e/suche-filter.spec.ts:20-33` (§12.1 Punkt 3).
 * jsdom kann diese Zusicherung strukturell nicht halten: `JournalFilter.test.tsx`
 * (Teil 5, T147) mockt `next/navigation` und prueft nur den Aufruf von
 * `router.replace` — dass der ECHTE Browser die Adresszeile danach tatsaechlich
 * traegt, beweist ausschliesslich ein Playwright-Lauf (§12.5-Tabelle: „Die
 * literale URL-Zusicherung `?q=Verband` bleibt — sie ist der einzige Beleg fuer
 * den URL-Vertrag"). T174-Befund: dieser Nachfolger fehlte bislang komplett.
 */
test.describe("lagerbuch — Journalsuche schreibt die literale URL (§12.1 Punkt 3)", () => {
  test("Debounce schreibt den Suchbegriff als ?q=… in die Adresse", async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung/journal",
    });
    await page.getByRole("searchbox", { name: "Suche" }).fill("Verband");
    // Debounced (300ms, JournalFilter.tsx:44-52) → die URL bekommt den q-Parameter.
    await expect(page).toHaveURL(/[?&]q=Verband/);
  });
});

/**
 * §11.5 Zustand 27, ECHT gerendert (T176a1).
 *
 * ⚠️ WARUM DAS HIER STEHEN MUSS UND NICHT IN VITEST GENUEGT. Die Check-
 * Detailseite ist eine **Server Component ohne Insel**. `pnpm build`,
 * `typecheck` und Vitest sehen genau die Fehler dort strukturell NICHT, die die
 * Seite umbringen: ein Compound-Zugriff auf antd oder ein Import aus dem
 * antd-Icon-Paket ergibt HTTP 500, und zwar schon beim Import, nicht beim
 * Rendern. Ein gruener Vitest-Lauf ueber `checkDetailInhalt()` beweist die
 * Auswahl des Zustands, nicht die Auslieferung der Seite.
 *
 * ⚠️ BEIDE Faelle stehen hier mit Absicht: der lesbare Check ist die Gegenprobe.
 * Ohne ihn belegte der Lauf nur „irgendetwas warnt", nicht „es warnt GENAU
 * dann". Ein Check mit 0 Positionen darf keine Warnung bekommen — das ist die
 * Unterscheidung, an der der ganze Zustand haengt.
 *
 * Die Datensaetze kommen aus `seed-lagerbuch.ts` (`checkFixtures`).
 */
test.describe("lagerbuch — Check-Detail benennt ein unlesbares Ergebnis (§11.5, 27)", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  test("ein unlesbares ergebnis wird benannt — als Warnung, nie als Fehler", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/checks/e2e-check-unlesbar"));

    // Erst der Status: ein 500 aus einer RSC-Falle wuerde sonst als „Text nicht
    // gefunden" durchgehen und wie ein Textfehler aussehen.
    expect(antwort?.status(), "die Seite muss ausliefern, nicht in eine RSC-Falle laufen").toBe(200);
    await expect(page.getByText(/server-side exception/i)).toHaveCount(0);

    await warteAufGestreamteInhalte(page); const meldung = page.locator(".ant-alert").filter({ hasText: "Ergebnis unlesbar" });
    await expect(meldung).toHaveCount(1);
    // ⚠️ `colorError === colorPrimary === #c8000f` (§6.6.5): ein roter Alert saehe
    // aus wie eine Primaeraktion. Die Klasse ist der einzige Beleg, der die
    // GERENDERTE Fassung prueft und nicht das Prop.
    await expect(meldung).toHaveClass(/ant-alert-warning/);
    await expect(meldung).not.toHaveClass(/ant-alert-error/);
  });

  test("ein legitim LEERER Check bekommt KEINE solche Warnung", async ({ page }) => {
    /**
     * ⚠️ DIE HAELFTE, DIE ZAEHLT. `e2e-check-leer` trägt ein gültiges, aber
     * leeres V2-Ergebnis — der Check hatte wirklich 0 Positionen. Genau dieser
     * Fall war vorher von „kaputt" nicht unterscheidbar; eine Warnung hier wäre
     * schlimmer als gar keine, weil sie dann auf jedem leeren Check stünde.
     */
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/checks/e2e-check-leer"));

    expect(antwort?.status()).toBe(200);
    await expect(page.getByText(/server-side exception/i)).toHaveCount(0);
    await warteAufGestreamteInhalte(page); await expect(page.getByText("Ergebnis unlesbar")).toHaveCount(0);
    /*
     * Die leeren Tabellen sagen weiter, was sie sagen dürfen — hier stimmt es ja.
     *
     * ⚠️ GERAHMT AUF DIE BREITE DARSTELLUNG, SONST SIND ES ZWEI KNOTEN
     * (DRK-451): seit der Kartenumstellung steht derselbe Leertext zweimal im
     * Baum — einmal als `<p data-rolle="schmalkarten-leer">` für die
     * Kartenliste, einmal als `<td>` der Tabelle. Beide sagen dasselbe, und
     * genau deshalb reisst ein ungerahmtes `getByText` an einer „strict mode
     * violation". Ein `.first()` waere hier die falsche Abhilfe: es griffe den
     * Knoten, der bei 1280px auf `display: none` steht.
     *
     * IDA-236: ein Abschnitt ohne Zeilen ist seitdem keine leere Tabelle mehr,
     * sondern eine Zeile der Sammelkarte — mit demselben Satz, einmal.
     */
    await expect(
      page.locator("#abschnitt-geraete").getByText("Keine Geräte in diesem Check."),
    ).toBeVisible();
  });

  test("ein gefüllter lesbarer Check bekommt KEINE solche Warnung", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/checks/e2e-check-lesbar"));

    expect(antwort?.status()).toBe(200);
    await expect(page.getByText(/server-side exception/i)).toHaveCount(0);
    /*
     * Die Seite ist da (der Abgleich des geseedeten Artikels steht drin) …
     *
     * ⚠️ `.first()` STAND HIER UND WAR AB DER KARTENUMSTELLUNG FALSCH
     * (DRK-451). Der Name steht jetzt zweimal da, und der ERSTE Treffer ist
     * der Kartentitel — Karten rendern vor der Tabelle und sind bei 1280px
     * verborgen. Playwright meldete das als `Received: hidden`, also als
     * fehlende Seite statt als verfehlten Greifer. Gerahmt trifft es wieder
     * die Darstellung, die hier gemeint ist.
     */
    /*
     * IDA-236: der Abgleich dieses Checks stimmt (3 Soll, 3 gezählt) — er steht
     * deshalb zuerst als Zeile „keine Abweichung" und erst nach „Anzeigen" als
     * Tabelle. Beides gehört zur Zusicherung: die Zeile darf die Zeilen nicht
     * verschlucken, und die Adresse merkt sich die Sicht.
     */
    await warteAufGestreamteInhalte(page);
    const abgleich = page.locator("#abschnitt-abgleich");
    await expect(abgleich).toContainText("keine Abweichung (1 Artikel)");
    await klickeWennRuhig(abgleich.getByRole("button", { name: "Anzeigen" }));
    await expect(
      page.locator("#abschnitt-abgleich [data-rolle='breitansicht']")
        .getByText("E2E Check Kompressen steril 10x10cm").first(),
    ).toBeVisible();
    await expect(page).toHaveURL(/[?&]alle=abgleich(?:&|$)/);
    // … und sagt nichts von unlesbar.
    await expect(page.getByText("Ergebnis unlesbar")).toHaveCount(0);
  });

  /**
   * DRK-197 — DIE SEITE ALS GANZES, NICHT NUR EIN ZUSTAND.
   *
   * ⛔ WARUM E2E UND NICHT VITEST: `/verwaltung/checks/[id]` ist eine Server
   * Component OHNE Insel. Für diese Klasse schreibt `CLAUDE.md` aus, dass
   * `build`, `typecheck` und Vitest die schlimmsten Fehler strukturell NICHT
   * sehen — ein Compound-Zugriff auf antd oder ein Zeichenimport ergibt HTTP
   * 500, und zwar schon beim Import, nicht beim Rendern. Ein grüner DOM-Test
   * beweist nicht, dass die Seite überhaupt antwortet.
   *
   * ⛔ JE ABSCHNITT EIN UNTERSCHEIDENDES MERKMAL, nicht eine Gesamtzahl. Eine
   * Zusicherung auf „fünf Karten" wäre auch dann grün, wenn vier davon leer
   * blieben; geprüft wird deshalb je Abschnitt ein Wert, den NUR dieser
   * Abschnitt zeigen kann.
   *
   * ⚠️ DER FALL LEBT IN DIESER DATEI UND NICHT IN EINER NEUEN: `_actions/
   * guards.test.ts` zählt die Einträge des e2e-Verzeichnisses hart ab.
   */
  test("die volle Detailseite rendert alle fünf Abschnitte und ihre Kennzahlen", async ({
    page,
  }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/checks/e2e-check-voll"));

    // Erst der Status — ein 500 aus einer RSC-Falle ginge sonst als „Text nicht
    // gefunden" durch und sähe wie ein Textfehler aus.
    expect(antwort?.status(), "die Seite muss ausliefern, nicht in eine RSC-Falle laufen").toBe(200);
    await expect(page.getByText(/server-side exception/i)).toHaveCount(0);

    // Und KEINE der drei Ausnahmemeldungen: dieser Check ist vollständig,
    // lesbar und abgeschlossen.
    await expect(page.getByText("Ergebnis unlesbar")).toHaveCount(0);
    await expect(page.getByText("Dieser Check läuft noch")).toHaveCount(0);
    await expect(page.getByText("alten Format")).toHaveCount(0);

    // Die vier Kennzahlen, mit ihren Zahlen — 5 soll / 2 ist, 3 gewünscht / 1 gebucht.
    const kachel = (beschriftung: string) =>
      page.locator("[data-kennzahl]", { hasText: beschriftung }).first();
    await expect(kachel("geprüfte Positionen")).toContainText("1");
    await expect(kachel("nachgefüllt")).toContainText("1");
    await expect(kachel("fehlt weiterhin")).toContainText("2");

    // Abgleich: der geseedete Artikel mit seiner Differenz.
    const abgleich = page.locator(".ant-card", { hasText: "Abgleich" }).first();
    await expect(abgleich).toContainText("E2E Check Kompressen steril 10x10cm");

    // Nachfüllung je Fach: das Fachlabel aus der Soll-Position.
    await expect(page.locator(".ant-card", { hasText: "Nachfüllung" }).first())
      .toContainText("E2E Fach");

    // Geräte: Name UND Bemerkung — die Bemerkung kann nur aus diesem Abschnitt
    // kommen und belegt, dass die Zeile wirklich aufgelöst wurde.
    const geraete = page.locator(".ant-card", { hasText: "Geräte" }).first();
    await expect(geraete).toContainText("E2E Spineboard");
    await expect(geraete).toContainText("E2E Riss im Gurt");

    // Sauerstoff: die Flasche und ihr gemessener Druck.
    const sauerstoff = page.locator(".ant-card", { hasText: "Sauerstoff" }).first();
    await expect(sauerstoff).toContainText("E2E O2 300");
    await expect(sauerstoff).toContainText("40");

    /*
     * Verfall: der abgelaufene Artikel.
     *
     * ⚠️ DIE ÜBERSCHRIFT TRÄGT DEN VORBEHALT MIT („gegen heute gerechnet",
     * §5.6.3) — die Ampel rechnet gegen HEUTE und nicht gegen den
     * Check-Zeitpunkt. Sie ist deshalb Teil der Zusicherung: fiele sie weg,
     * läse sich die Spalte wie ein Stand von damals.
     */
    const verfall = page.locator(".ant-card", { hasText: "Verfall" }).first();
    await expect(verfall).toContainText("E2E Verfall NaCl");
    await expect(verfall).toContainText("gegen heute gerechnet");

    /*
     * IDA-236: eine Kachel mit einer Zahl über null springt zu ihrem Abschnitt.
     * Erst NACH den Abschnitten oben, damit der Sprung wirklich scrollen muss.
     */
    await klickeWennRuhig(page.getByRole("link", { name: /fehlt weiterhin/ }));
    await expect(page).toHaveURL(/#abschnitt-abgleich$/);
    await expect(page.locator("#abschnitt-abgleich")).toBeInViewport();
  });

  test("die Übersicht kennzeichnet die Zeile, statt eine ruhige 0 zu zeigen", async ({ page }) => {
    // §11.5:10332 spricht von der ZEILE. `/verwaltung/checks` ist die Fläche, auf
    // der jemand nach Auffälligkeiten sucht — dort ist die 0 das Irreführende.
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/checks"));

    expect(antwort?.status()).toBe(200);
    await expect(page.getByText(/server-side exception/i)).toHaveCount(0);

    // GENAU EINE Zeile trägt das Wort — der kaputte Datensatz. Die Zahl ist
    // bewusst nicht an die Gesamtzahl der Zeilen gekoppelt: läuft der
    // Helfer-Spec vorher, steht hier eine weitere (gültige) Check-Zeile.
    await expect(page.getByRole("row").filter({ hasText: "unlesbar" })).toHaveCount(1);

    /*
     * DIE GEGENPROBE AUF DERSELBEN FLÄCHE — an einer BENANNTEN lesbaren Zeile,
     * nicht am Wort „vollständig".
     *
     * ⚠️ Warum nicht „vollständig": die KAPUTTE Zeile trägt es mit. Bei
     * zerstörtem `ergebnis` sind alle Zähler 0, `ergebnisChips` pusht deshalb
     * keinen einzigen Chip und schiebt am Ende den Vollständig-Chip nach
     * (`checks/page.tsx`). Dieselbe Zeile sagt also „unlesbar" in der
     * Positionen-Spalte und grün „vollständig" in der Ergebnis-Spalte. Die
     * frühere Fassung wäre damit auch dann grün gewesen, wenn
     * `e2e-check-unlesbar` die EINZIGE Zeile der Tabelle wäre — genau das, was
     * ihr eigener Kommentar ausschließen wollte. Sie war vakuös.
     *
     * Der Link trägt `detailHref = /verwaltung/checks/<id>` und ist damit der
     * einzige Anker, der eine BESTIMMTE Zeile trifft: der Fahrzeugname taugt
     * nicht (alle drei Seed-Checks hängen an `e2e-fahrzeug`), die Zeitspalte
     * ebenso wenig.
     *
     * ⚠️ Der grüne Chip auf der kaputten Zeile ist ein VORBESTEHENDER Befund und
     * wird hier bewusst nicht mitrepariert — Chip und offener Check gehören
     * zusammen geplant (DRK-196, Runbook §14).
     */
    const lesbar = page
      .getByRole("row")
      .filter({ has: page.locator('a[href$="/verwaltung/checks/e2e-check-lesbar"]') });
    await expect(lesbar).toHaveCount(1);
    await expect(lesbar).not.toContainText("unlesbar");
  });
});

/**
 * DRK-480 — DER 404 DER DETAILROUTEN IST EIN ECHTER 404.
 *
 * ⛔ UNTER EINER `loading.tsx` KAM ER ALS 200 AN (Falle 23, `CLAUDE.md`): der
 * Ladezustand war mit Status 200 schon gestreamt, wenn die Seite `notFound()`
 * rief. Gemessen gegen `build`/`start`: unbekanntes Geraet und unbekanntes
 * Fahrzeug je 200. Seitdem prueft das `layout.tsx` jedes Segments vor der
 * Grenze. Vitest und `next build` sehen den Status nicht — nur ein Lauf wie
 * dieser.
 *
 * ⚠️ DIE GEGENPROBE GEHOERT DAZU: ein Layout, das ALLES ablehnt, waere unten
 * ebenfalls gruen. Deshalb je Route mit Seed-Datensatz auch der 200.
 */
test.describe("lagerbuch — Detailrouten antworten auf Unbekanntes mit 404 (DRK-480)", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  test("unbekannte ID auf allen sieben Detailrouten, Lager-ID als Fahrzeug", async ({ page }) => {
    for (const pfad of [
      "/verwaltung/bz/gibt-es-nicht",
      "/verwaltung/checks/gibt-es-nicht",
      "/verwaltung/fahrzeuge/gibt-es-nicht",
      // Eine bekannte Lager-ID ist noch kein Fahrzeugblatt.
      "/verwaltung/fahrzeuge/handlager",
      "/verwaltung/geraete/gibt-es-nicht",
      "/verwaltung/inventur/verlauf/gibt-es-nicht",
      "/verwaltung/sauerstoff/gibt-es-nicht",
      "/verwaltung/vorlagen/gibt-es-nicht",
      // Die Unterseite liegt unter derselben Grenze und demselben Layout.
      "/verwaltung/bz/gibt-es-nicht/kontrolle",
    ]) {
      const antwort = await page.goto(lagerbuchUrl(pfad));
      expect(antwort?.status(), pfad).toBe(404);
    }
  });

  test("bekannte ID liefert weiter 200", async ({ page }) => {
    for (const pfad of [
      "/verwaltung/checks/e2e-check-lesbar",
      "/verwaltung/fahrzeuge/e2e-fahrzeug",
      "/verwaltung/geraete/e2e-geraet",
      "/verwaltung/sauerstoff/e2e-o2",
      "/verwaltung/vorlagen/e2e-vorlagenfeld-tpl",
    ]) {
      const antwort = await page.goto(lagerbuchUrl(pfad));
      expect(antwort?.status(), pfad).toBe(200);
    }
  });
});

/**
 * DER REITER „Sauerstoff" AM FAHRZEUGBLATT. Die Spalten mit `render` leben in
 * einer Client-Insel; stünden sie in der Server Component, bräche die Seite erst
 * hier (Falle 9) — jsdom sieht das nicht.
 */
test.describe("lagerbuch — Sauerstoff am Fahrzeugblatt", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  test("zeigt die Flasche der Einheit mit Nenndruck und führt aus der Kennzahl hin", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge/e2e-fahrzeug"));
    expect(antwort!.status()).toBe(200);
    await warteAufGestreamteInhalte(page);
    await expect(page.getByRole("tab", { name: /^Sauerstoff/ })).toBeVisible();

    const blatt = await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge/e2e-fahrzeug?reiter=sauerstoff"));
    expect(blatt!.status()).toBe(200);
    await warteAufGestreamteInhalte(page);
    const reiter = page.locator("[role='tabpanel']:not([hidden])");
    await expect(reiter).toContainText("E2E O2 300");
    await expect(reiter).toContainText("Nenndruck 300 bar");
    await expect(page.locator("[data-kennzahl]", { hasText: "Sauerstoff: Wechsel fällig" }))
      .toHaveCount(1);
  });
});
