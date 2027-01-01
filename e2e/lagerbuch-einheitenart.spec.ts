import { test, expect, type Page } from "@playwright/test";
import { pille } from "./helpers/verwaltung";
import { devLogin, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import {
  E2E_FAHRZEUG_NAME, LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl,
} from "./helpers/lagerbuch";

/**
 * FAHRZEUG ODER TASCHE — DIE ART DER VERWALTETEN EINHEIT (DRK-309).
 *
 * ⚠️ WARUM DIESER TEST NEBEN `uebersichten.test.tsx` UND
 * `EinheitenartWahl.test.tsx` STEHT. Beide bestaetigen `textContent` in jsdom,
 * und beide koennen die zwei teuersten Ausfaelle dieser Aenderung STRUKTURELL
 * nicht sehen:
 *
 *  1. Das Einheitenblatt ist eine Server Component und liest jetzt
 *     `einheitenartLabel` aus `_lib/konstanten.ts`. Waere dieses Modul je mit
 *     `"use client"` versehen, bekaeme die Seite eine Client-Referenz statt des
 *     Wertes — HTTP 500 fuer die ganze Seite, waehrend `typecheck`, `build` und
 *     Vitest gruen bleiben (Falle 6, `CLAUDE.md`). Nur ein echter Abruf zeigt
 *     das, und deshalb steht unten ueberall `expect(antwort!.status()).toBe(200)`.
 *  2. Die Liste bekam eine SIEBTE Spalte mit einer eigenen `render`-Funktion.
 *     Entstuende die in der Server Component statt in der Client-Insel, lehnte
 *     React die Serialisierung ab (Falle 9) — auch das sieht nur ein Abruf.
 *
 * Der Seed liefert zwei eigene, INAKTIVE Einheiten (`einheitenartFixtures`):
 * „E2E Sanitätstasche" ist eine Tasche, „E2E Rucksack ohne Art" traegt den
 * Zwischenstand aus Migration 0010. Der Nachtrag unten ist EINSEITIG — es gibt
 * bewusst keinen Weg zurueck nach „nicht zugeordnet" —, deshalb setzt die Spec
 * ihn am Ende auf „Fahrzeug" und laesst ihn dort: der zweite Lauf findet dann
 * eine zugeordnete Einheit vor und prueft denselben WECHSEL statt des
 * Erstnachtrags.
 */
test.describe("Art der Einheit: Fahrzeug oder Tasche", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  const karte = (page: Page, id: string) => page.locator(`[data-rolle='karte'][href$='/fahrzeuge/${id}']`);

  test("trennt Fahrzeuge und Taschen; der Zwischenstand steht bei den Fahrzeugen und fragt nach", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge"));
    expect(antwort!.status()).toBe(200);
    await warteAufGestreamteInhalte(page);
    await expect(karte(page, "e2e-fahrzeug")).toBeVisible();
    await expect(karte(page, "e2e-tasche")).toHaveCount(0);

    const taschen = await page.goto(lagerbuchUrl("/verwaltung/taschen"));
    expect(taschen!.status()).toBe(200);
    await warteAufGestreamteInhalte(page);
    await expect(karte(page, "e2e-tasche")).toBeVisible();
    await expect(karte(page, "e2e-fahrzeug")).toHaveCount(0);
  });

  test("legt unter „Taschen“ eine Tasche an und öffnet sie", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/taschen"));
    expect(antwort!.status()).toBe(200);

    await klickeWennRuhig(page.getByRole("button", { name: "Neue Tasche" }));
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Name").fill("E2E Tasche neu");

    // Auf die Antwort warten, nicht auf eine spaetere Zustandsaenderung (Falle 10).
    const gespeichert = page.waitForResponse((r) =>
      r.request().method() === "POST" && r.url().includes("/verwaltung/taschen"));
    await dialog.getByRole("button", { name: "Anlegen" }).click();
    expect((await gespeichert).status()).toBe(200);

    await page.waitForURL(/\/verwaltung\/fahrzeuge\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name: "E2E Tasche neu" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Taschen" }).first()).toBeVisible();
  });

  /**
   * ⚠️ DAS GEDRUCKTE BLATT IST DIE FLAECHE, AUF DER DIE ART AM MEISTEN ZAEHLT
   * (Reviewbefund zu DRK-309). Es liegt auf dem Tisch und laesst sich nicht
   * nachschlagen: wer eine Sanitaetstasche vor sich hat und „Fahrzeug-
   * Checkliste" liest, greift zum falschen Blatt oder zweifelt an seinem.
   *
   * ⚠️ UND NUR EIN ECHTER ABRUF ZEIGT ES. Die Druckseite liegt in der
   * Routengruppe `(druck)` ohne `FullShell`; dass sie mit einer Tasche in der
   * Auswahl ueberhaupt HTTP 200 liefert, ist keine Aussage, die Vitest treffen
   * kann (Fallen 1/6/7 aus `CLAUDE.md`).
   */
  test("ueberschreibt das Checklistenblatt einer Tasche nach ihrer Art", async ({ page }) => {
    const antwort = await page.goto(
      lagerbuchUrl("/verwaltung/checklisten?fz=e2e-tasche"));
    expect(antwort!.status()).toBe(200);

    const blatt = page.locator("[data-testid='lb-cl-blatt']");
    await expect(blatt).toHaveCount(1);
    await expect(blatt.locator(".lb-cl-meta")).toContainText("Taschen-Checkliste");
    await expect(blatt.locator(".lb-cl-meta")).not.toContainText("Fahrzeug-Checkliste");
    // Die Seite zaehlt neutral — ein Bogen mischt Fahrzeuge und Taschen.
    await expect(page.getByTestId("lb-cl-zahl")).toContainText("1 Einheit, ein Blatt");
  });

  test("nennt die Art im Kopf der Check-Detailseite", async ({ page }) => {
    /*
     * ⚠️ DIESER KOPF IST DER EINZIGE ORT, AN DEM EIN LINK VON AUSSEN LANDET
     * (DRK-309, Reviewrunde 11). In der Historie daneben steht die Zeile in
     * der Form „Name · Art · Kennung"; wer von dort hierher tippt — oder aus
     * einer Mail —, bekam bis hierher einen blossen Namen, den sich ein
     * Fahrzeug und eine gleichnamige Tasche teilen duerfen.
     *
     * ⚠️ UND ER GEHOERT IN EINEN ECHTEN ABRUF, nicht nur in `page.test.tsx`:
     * die Detailseite ist eine Server Component und liest `einheitMeta` aus
     * `_lib/konstanten.ts`. Traege dieses Modul je ein `"use client"`, bekaeme
     * sie eine Client-Referenz statt des Wertes — HTTP 500 fuer die ganze
     * Seite, waehrend `typecheck`, `build` und Vitest gruen bleiben (Falle 6,
     * `CLAUDE.md`). Deshalb steht der Status hier vor dem Text.
     */
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/checks/e2e-check-lesbar"));
    expect(antwort!.status()).toBe(200);
    await expect(page.getByText(/server-side exception/i)).toHaveCount(0);

    await expect(page.getByRole("heading", { level: 1 }))
      .toHaveText(`${E2E_FAHRZEUG_NAME} · Fahrzeug · MS-E2E-1`);
  });

  test("traegt die Art am Einheitenblatt nach und zeigt sie danach auf der ganzen Seite", async ({ page }) => {
    // IDA-232: die Wahl der Art steht in den „Einstellungen".
    const pfad = "/verwaltung/fahrzeuge/e2e-ohne-art?reiter=einstellungen";
    const antwort = await page.goto(lagerbuchUrl(pfad));
    expect(antwort!.status()).toBe(200);
    // Falle 22: kurz nach `load` steht die Artwahl doppelt im DOM (versteckte Streaming-Kopie).
    await warteAufGestreamteInhalte(page);

    const artPille = (art: string) => pille(page, "Art", art);
    const vorher = await artPille("Fahrzeug").getAttribute("aria-pressed") === "true";

    /*
     * ⚠️ BEIDE KLICKS MUESSEN DIE ART WIRKLICH AENDERN — und der zweite tat
     * das lange nicht. `EinheitenartWahl.waehlen` steigt bei
     * `naechste === wert` sofort aus, ohne zu senden; ein Klick auf den schon
     * gesetzten Wert loest also KEINEN Rundlauf aus, und ein
     * `waitForResponse` daneben wartet auf eine Antwort, die es nie geben
     * wird. Vorher stand hier fest „danach wieder Fahrzeug", damit der
     * naechste Lauf denselben Weg findet: auf einer frischen Datenbank traegt
     * `e2e-ohne-art` gar keine Art, der erste Klick setzte damit „Fahrzeug",
     * und der zweite klickte genau darauf — ins Zeitbudget.
     *
     * Die Gegenprobe ist deshalb immer die ANDERE Art als das erste Ziel.
     * Damit ist der Fall unabhaengig vom Ausgangszustand: er laeuft auf einer
     * frischen Datenbank (keine Art) genauso wie auf einer, die schon eine
     * traegt — und beide Klicks sind in jedem Fall echte Wechsel.
     * Zurueck nach „nicht zugeordnet" fuehrt kein Weg, das ist Absicht.
     */
    const ziel = vorher ? "Tasche" : "Fahrzeug";
    const gegenprobe = ziel === "Fahrzeug" ? "Tasche" : "Fahrzeug";
    /*
     * ⚠️ DER GREIFER AUF DIE ANTWORT IST BREIT, UND DAS IST GEMESSEN, NICHT
     * BEQUEM. `r.url().includes("e2e-ohne-art")` lief dreimal in das volle
     * Zeitbudget, während derselbe Vorgang eine Zusicherung weiter oben mit
     * `includes("/verwaltung/fahrzeuge")` durchlief — die Adresse, auf die
     * eine Server Action POSTet, ist also nicht verlässlich die des
     * Einheitenblatts. Ein zu enger Greifer wartet dann auf eine Antwort, die
     * es gibt, und meldet sich als Zeitüberschreitung (dieselbe Klasse wie
     * Falle 10: der Test misst etwas anderes, als sein Name sagt).
     */
    const gespeichert = page.waitForResponse((r) =>
      r.request().method() === "POST" && r.url().includes("/verwaltung/fahrzeuge"));
    await klickeWennRuhig(artPille(ziel));
    expect((await gespeichert).status()).toBe(200);
    /*
     * ⚠️ UND DIE SICHTBARE WIRKUNG DANEBEN, OHNE NEULADEN. Die Pille zeigt den
     * Wert vom SERVER (`EinheitenartWahl`): gedrückt ist sie erst, wenn die
     * Seite mit der neuen Art zurückgekommen ist.
     */
    await expect(artPille(ziel)).toHaveAttribute("aria-pressed", "true");

    // Die Seite liest den Wert aus der Datenbank — hier als Beleg, dass die
    // Angabe den Seitenwechsel ueberlebt und nicht nur im Speicher stand.
    const zurueck = page.waitForResponse((r) =>
      r.request().method() === "POST" && r.url().includes("/verwaltung/fahrzeuge"));
    await klickeWennRuhig(artPille(gegenprobe));
    expect((await zurueck).status()).toBe(200);
    await expect(artPille(gegenprobe)).toHaveAttribute("aria-pressed", "true");

    const erneut = await page.goto(lagerbuchUrl(pfad));
    expect(erneut!.status()).toBe(200);
    await expect(artPille(gegenprobe)).toHaveAttribute("aria-pressed", "true");
  });
});
