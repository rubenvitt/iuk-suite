import { expect, test, type Page } from "@playwright/test";
import { devLogin, E2E_PORT, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import { E2E_TECHNIK_FAHRZEUG_ID } from "./helpers/fahrzeuge";
import { E2E_TECHNIK_EINHEIT_ID, E2E_TOKEN_TECHNIK, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * IDA-490, Etappe 2 — DER TECHNISCHE CHECK VOM FAHRZEUG-QR BIS IN DIE VERWALTUNG. Die Karte `E2E_TOKEN_TECHNIK`
 * hängt an einer Lagerbuch-Einheit, die mit `E2E_TECHNIK_FAHRZEUG_ID` verknüpft ist (beide Seeds). Ohne Anmeldung:
 * Karte → „Fahrzeug prüfen“ → „Technik prüfen“ → Übergang auf den Host der Fahrzeugverwaltung → Check mit einem neuen Mangel
 * „nicht einsatzbereit“ → abschließen. Danach steht in der Verwaltung die Meldung, und das Fahrzeug ist rot.
 * Dieselbe Sendung ein zweites Mal legt nichts doppelt an.
 *
 * Nur diese Spec liest das Fahrzeug: es ist danach gesperrt. Die Tests laufen nacheinander.
 */
const FAHRZEUGE = `http://fahrzeuge.localtest.me:${E2E_PORT}`;
const BESCHREIBUNG = `E2E Bremslicht hinten links ohne Funktion ${Date.now() % 100_000}`;

test.describe.configure({ mode: "serial" });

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

test("Mangel am Fahrzeug melden: vom Fahrzeug-QR zur Ausrüstung und zurück, und ohne Anmeldung über den Meldelink", async ({ page, browser, request }) => {
  await request.get(`${FAHRZEUGE}/melden/senden`, { maxRedirects: 0 }).catch(() => undefined);
  const gesendet = (p: Page) => p.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/melden/senden");

  // Vom Fahrzeug-QR: „Mangel melden“ beginnt am Fahrzeug, „Ausrüstung“ führt ins Lagerbuch und wieder zurück.
  await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_TECHNIK}`));
  await page.locator("[data-rolle='wahl-mangel']").click();
  await page.waitForURL((u) => u.hostname === "fahrzeuge.localtest.me" && u.pathname === "/melden");
  await warteAufGestreamteInhalte(page);
  await page.locator("[data-rolle='zu-ausruestung']").click();
  await page.waitForURL((u) => u.pathname === "/helfer/mangel" && u.searchParams.get("ort") === E2E_TECHNIK_EINHEIT_ID);
  await page.locator("[data-rolle='zu-fahrzeug']").click();
  await page.waitForURL((u) => u.pathname === "/melden");
  await warteAufGestreamteInhalte(page);
  await page.getByRole("button", { name: "Blinker", exact: true }).click();
  await page.locator("[data-rolle='weiter']").click();
  const mangel = page.locator("[data-rolle='mangel']");
  await expect(mangel).toHaveCount(1);
  await mangel.locator("[data-rolle='beschreibung']").fill(`E2E Blinker vorn links flackert ${BESCHREIBUNG}`);
  await mangel.getByRole("radio", { name: "Ja", exact: true }).click();
  await page.getByLabel("Vor- und Nachname").fill("Erika Beispiel");
  const ausDemLagerbuch = gesendet(page);
  await page.locator("[data-rolle='senden']").click();
  expect((await ausDemLagerbuch).status()).toBe(200);
  await expect(page.locator("[data-rolle='melden-fertig']")).toContainText("Mangel gemeldet");

  // Die Verwaltung legt einen Meldelink an.
  const verwaltung = await browser.newContext();
  const seite = await verwaltung.newPage();
  await devLogin(seite, { host: "fahrzeuge.localtest.me", groups: "fahrzeuge-admin", callbackPath: "/meldungen" });
  await seite.goto(`${FAHRZEUGE}/meldungen`);
  await warteAufGestreamteInhalte(seite);
  const bezeichnung = `E2E Aushang ${Date.now() % 100_000}`;
  await seite.getByLabel("Neuer Link").fill(bezeichnung);
  await seite.getByRole("button", { name: "Link anlegen" }).click();
  const adresse = (await seite.getByTestId("neuer-meldelink").textContent())!;
  await expect(seite.getByRole("img", { name: `QR-Code: ${bezeichnung}` })).toBeVisible();

  // Ohne Anmeldung: Fahrzeug wählen, melden.
  const halle = await browser.newContext();
  const telefon = await halle.newPage();
  await telefon.goto(adresse);
  await warteAufGestreamteInhalte(telefon);
  await telefon.locator("[data-rolle='fahrzeugwahl']").getByRole("link", { name: /99-65-1/ }).click();
  await expect(telefon.locator("[data-rolle='mangel-melden']")).toBeVisible();
  await telefon.getByRole("button", { name: "Anderer Schaden", exact: true }).click();
  await telefon.locator("[data-rolle='weiter']").click();
  await telefon.locator("[data-rolle='beschreibung']").fill(`E2E Sitzbezug gerissen ${BESCHREIBUNG}`);
  await telefon.getByRole("radio", { name: "Ja", exact: true }).click();
  await telefon.getByLabel("Vor- und Nachname").fill("Max Beispiel");
  const ueberLink = gesendet(telefon);
  await telefon.locator("[data-rolle='senden']").click();
  expect((await ueberLink).status()).toBe(200);
  await expect(telefon.locator("[data-rolle='melden-fertig']")).toBeVisible();

  // Beide stehen in der Verwaltung; nach dem Widerruf öffnet der Link nichts mehr.
  await seite.goto(`${FAHRZEUGE}/meldungen?fahrzeug=${E2E_TECHNIK_FAHRZEUG_ID}`);
  await warteAufGestreamteInhalte(seite);
  const zeilen = seite.getByRole("table", { name: "Meldungen" }).locator("[data-row-key]").filter({ hasText: "Direktmeldung" });
  await expect(zeilen.filter({ hasText: "E2E Blinker" }).first()).toBeVisible();
  await expect(zeilen.filter({ hasText: "E2E Sitzbezug" }).first()).toBeVisible();
  await seite.getByRole("button", { name: `Link widerrufen: ${bezeichnung}` }).click();
  await seite.getByRole("button", { name: "Widerrufen", exact: true }).last().click();
  await expect(seite.getByRole("button", { name: `Link widerrufen: ${bezeichnung}` })).toHaveCount(0);
  await telefon.goto(adresse);
  await expect(telefon.locator("[data-rolle='ohne-zugang']")).toBeVisible();
  await halle.close();
  await verwaltung.close();
});

test("Fuhrparkcheck: überfällig in Tafel und Akte, neuer eigener Punkt im Check, der Abschluss setzt die Frist neu", async ({ page, request }) => {
  await request.get(`${FAHRZEUGE}/technik/senden`, { maxRedirects: 0 }).catch(() => undefined);
  await devLogin(page, { host: "fahrzeuge.localtest.me", groups: "fahrzeuge-admin" });

  await page.goto(`${FAHRZEUGE}/`);
  await warteAufGestreamteInhalte(page);
  await expect(page.locator("[data-aufgaben='fuhrparkcheck']").getByRole("link", { name: /99-65-1/ })).toBeVisible();
  await page.goto(`${FAHRZEUGE}/tafel`);
  await warteAufGestreamteInhalte(page);
  await expect(page.locator("[data-rolle='fuhrpark-ueberfaellig']:visible").first()).toBeVisible();

  await page.goto(`${FAHRZEUGE}/fahrzeug/${E2E_TECHNIK_FAHRZEUG_ID}`);
  await warteAufGestreamteInhalte(page);
  const karte = page.locator("[data-karte='fuhrpark']");
  await expect(karte).toContainText("überfällig");
  const termin = await karte.locator("[data-rolle='fuhrpark-termin']").textContent();

  // Ein weiterer Punkt in der eigenen Kategorie.
  await karte.getByRole("button", { name: "Eigene Prüfpunkte" }).click();
  await page.getByRole("button", { name: "Prüfpunkt hinzufügen" }).click();
  await page.getByLabel("Prüfpunkt 2", { exact: true }).fill("Stützen");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByText("Prüfpunkte gespeichert.")).toBeVisible();

  // Der technische Check kennt die eigenen Punkte nicht, der Fuhrparkcheck schon.
  await page.goto(`${FAHRZEUGE}/technik?fahrzeug=${E2E_TECHNIK_FAHRZEUG_ID}`);
  await warteAufGestreamteInhalte(page);
  await expect(page.locator("[data-rolle='technik-check']")).toBeVisible();
  await expect(page.getByText("Kranhaken")).toHaveCount(0);
  await page.goto(`${FAHRZEUGE}/fahrzeug/${E2E_TECHNIK_FAHRZEUG_ID}`);
  await warteAufGestreamteInhalte(page);
  await karte.locator("[data-rolle='fuhrpark-starten']").click();
  await page.waitForURL((u) => u.pathname === "/technik" && u.searchParams.get("art") === "fuhrpark");
  await warteAufGestreamteInhalte(page);
  await expect(page.locator("[data-punkt^='x_']")).toHaveCount(2);
  await page.getByLabel("Vor- und Nachname").fill("Erika Beispiel");
  await page.locator("[data-rolle='km']").fill("50200");
  for (const punkt of await page.locator("[data-rolle='punkt']").all()) {
    const voll = punkt.getByRole("radio", { name: "voll", exact: true });
    if (await voll.count() > 0) await voll.click();
    await punkt.getByRole("radio", { name: "In Ordnung", exact: true }).click();
  }
  const antwort = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/technik/senden");
  await page.locator("[data-rolle='abschliessen']").click();
  expect((await antwort).status()).toBe(200);
  await expect(page.locator("[data-rolle='check-fertig']")).toContainText("Fuhrparkcheck gespeichert");

  await page.goto(`${FAHRZEUGE}/fahrzeug/${E2E_TECHNIK_FAHRZEUG_ID}`);
  await warteAufGestreamteInhalte(page);
  await expect(karte).not.toContainText("überfällig");
  await expect(karte.locator("[data-rolle='fuhrpark-termin']")).not.toHaveText(termin!);
});

test("Hallenplan: Stellplatz anlegen, ziehen, zu großes Fahrzeug gewarnt, Hallentafel zeigt ihn mit und ohne Anmeldung (IDA-492)", async ({ page, browser }) => {
  const platz = `E2E ${Date.now() % 100_000}`;
  const HALLE = "standort=Bad+Bevensen";
  await devLogin(page, { host: "fahrzeuge.localtest.me", groups: "fahrzeuge-admin" });
  await page.goto(`${FAHRZEUGE}/hallenplan?${HALLE}`);
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Grundriss bearbeiten" }));
  await page.getByRole("button", { name: "Stellplatz", exact: true }).click();
  await page.locator("#hp-name").fill(platz);
  await page.locator("#hp-laenge").fill("6,5");
  await page.locator("#hp-hoehe").fill("3,5");

  // Der neue Platz liegt in der Mitte; gezogen wird er nach rechts unten (Falle 11: schrittweise).
  const teil = page.locator("[data-teil='platz']").filter({ hasText: platz });
  await teil.scrollIntoViewIfNeeded();
  const vorher = (await teil.boundingBox())!;
  const [x, y] = [vorher.x + vorher.width / 2, vorher.y + vorher.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 30, { steps: 6 });
  await page.mouse.move(x + 120, y + 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await teil.boundingBox())!.x - vorher.x).toBeGreaterThan(90);

  // Die Auswahl führt das zu lange Fahrzeug gesondert; wählen lässt es sich trotzdem.
  await page.locator("#hp-fahrzeug").click();
  const liste = page.locator(".ant-select-dropdown:visible");
  await expect(liste.getByText("Passt nicht", { exact: true })).toBeVisible();
  await liste.getByText(/99-65-1.*0,5 m zu lang/).click();
  await expect(page.locator("[data-rolle='fahrzeug-masse']")).toContainText("0,5 m zu lang");
  await klickeWennRuhig(page.getByRole("button", { name: "Speichern", exact: true }));
  await expect(page.getByText("Grundriss gespeichert.")).toBeVisible();

  await page.goto(`${FAHRZEUGE}/hallenplan?${HALLE}`);
  await warteAufGestreamteInhalte(page);
  await expect(teil).toContainText("99-65-1");
  await expect(teil).toContainText("0,5 m zu lang");

  // Die Hallentafel ohne Anmeldung: ein bestehender Link öffnet auch den Grundriss.
  await page.goto(`${FAHRZEUGE}/tafel`);
  await warteAufGestreamteInhalte(page);
  await page.getByLabel("Neuer Link").fill(`Hallenplan ${platz}`);
  await klickeWennRuhig(page.getByRole("button", { name: "Link anlegen" }));
  const adresse = (await page.getByTestId("neuer-hallenlink").textContent())!;
  const bildschirm = await browser.newContext();
  const halle = await bildschirm.newPage();
  await halle.goto(adresse);
  await expect(halle.getByRole("heading", { name: "Fahrzeuge · Termine" })).toBeVisible();
  await halle.getByRole("link", { name: "Halle Bad Bevensen" }).click();
  await expect(halle.locator("[data-teil='platz']").filter({ hasText: platz })).toContainText("99-65-1");
  expect((await halle.goto(`${FAHRZEUGE}/hallentafel?${HALLE}`))?.status()).toBe(404);
  await bildschirm.close();
});

test("Letzter Mangel erledigt: Freigabe an der Meldung; Werkstatt steht auf den Tafeln und geht wieder (IDA-495)", async ({ page }) => {
  await devLogin(page, { host: "fahrzeuge.localtest.me", groups: "fahrzeuge-admin" });
  const akte = async () => {
    await page.goto(`${FAHRZEUGE}/fahrzeug/${E2E_TECHNIK_FAHRZEUG_ID}`);
    await warteAufGestreamteInhalte(page);
  };
  const karte = page.locator("[data-karte='einsatz']");
  await akte();
  const offen = await karte.locator("[data-rolle='meldungen'] a").evaluateAll((l) => l.map((a) => a.getAttribute("href")!));
  expect(offen.length).toBeGreaterThan(0);
  for (const [i, href] of offen.entries()) {
    await page.goto(`${FAHRZEUGE}${href}`);
    await warteAufGestreamteInhalte(page);
    await expect(page.locator("[data-karte='freigabe']")).toHaveCount(0);
    await page.getByRole("radio", { name: "Erledigt", exact: true }).click();
    await page.getByLabel("Maßnahme").fill("Instand gesetzt");
    await klickeWennRuhig(page.locator("[data-karte='bearbeitung']").getByRole("button", { name: "Speichern" }));
    await expect(page.locator("[data-karte='verlauf']")).toContainText("Status: Erledigt");
    if (i < offen.length - 1) await expect(page.locator("[data-karte='freigabe']")).toHaveCount(0);
  }
  await klickeWennRuhig(page.getByRole("button", { name: "Fahrzeug freigeben" }));
  await page.getByLabel("Ich gebe das Fahrzeug frei.").click();
  await page.getByRole("dialog").getByRole("button", { name: "Speichern" }).click();
  await expect(page.locator("[data-rolle='einsatz']")).toHaveText("einsatzbereit");
  await expect(page.locator("[data-karte='freigabe']")).toHaveCount(0);

  await akte();
  await klickeWennRuhig(page.getByRole("button", { name: "In die Werkstatt" }));
  await expect(karte).toContainText("In der Werkstatt seit");
  await page.goto(`${FAHRZEUGE}/tafel`);
  await warteAufGestreamteInhalte(page);
  await expect(page.locator("[data-rolle='einsatz']:visible").filter({ hasText: "Werkstatt" })).toHaveCount(1);
  await page.goto(`${FAHRZEUGE}/halle?standort=Bad+Bevensen`);
  await expect(page.locator("[data-teil='platz'][data-einsatz='werkstatt']").first()).toContainText("99-65-1");

  await akte();
  await klickeWennRuhig(page.getByRole("button", { name: "Zurück aus der Werkstatt" }));
  await expect(page.getByRole("button", { name: "In die Werkstatt" })).toBeVisible();
  await expect(karte).not.toContainText("Werkstatt");
});
