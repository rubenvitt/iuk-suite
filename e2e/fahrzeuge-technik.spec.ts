import { expect, test, type Locator, type Page } from "@playwright/test";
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

  // Ohne Namen: der Check geht trotzdem durch (IDA-533).
  await expect(page.getByLabel("Vor- und Nachname")).toHaveValue("");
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
  // IDA-552: die ganze Zeile öffnet die Meldung, nicht nur die Kurzbeschreibung.
  await klickeWennRuhig(zeilen.getByRole("cell").first());
  await seite.waitForURL((u) => /^\/meldungen\/.+/.test(u.pathname));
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
  // IDA-534: Fahrzeug und Ausrüstung liegen auf zwei Hosts und tragen denselben Kopf und dieselben Reiter.
  const rahmen = async () => [
    await page.locator("header").evaluateAll((h) => h.map((x) => `${(x as HTMLElement).innerText} ${getComputedStyle(x).backgroundColor} ${x.getBoundingClientRect().height}`)),
    await page.getByTestId("lb-tableiste").locator("a").evaluateAll((a) => a.map((x) => `${(x as HTMLAnchorElement).href} ${x.getAttribute("aria-current")}`)),
    await page.getByRole("heading", { level: 1 }).evaluateAll((h) => h.map((x) => `${x.textContent} ${Math.round(x.getBoundingClientRect().left)}/${Math.round(x.getBoundingClientRect().top)}`)),
  ];
  const amFahrzeug = await rahmen();
  await page.locator("[data-rolle='zu-ausruestung']").click();
  await page.waitForURL((u) => u.pathname === "/helfer/mangel" && u.searchParams.get("ort") === E2E_TECHNIK_EINHEIT_ID);
  await warteAufGestreamteInhalte(page);
  expect(await rahmen()).toEqual(amFahrzeug);
  await page.locator("[data-rolle='zu-fahrzeug']").click();
  await page.waitForURL((u) => u.pathname === "/melden");
  await warteAufGestreamteInhalte(page);
  await page.getByRole("checkbox", { name: "Blinker", exact: true }).check();
  await page.locator("[data-rolle='weiter']").click();
  const mangel = page.locator("[data-rolle='mangel']");
  await expect(mangel).toHaveCount(1);
  await mangel.locator("[data-rolle='beschreibung']").fill(`E2E Blinker vorn links flackert ${BESCHREIBUNG}`);
  await mangel.getByRole("radio", { name: "Ja", exact: true }).click();
  await page.getByLabel("Dein Name (freiwillig)").fill("Erika Beispiel");
  const ausDemLagerbuch = gesendet(page);
  await page.locator("[data-rolle='senden']").click();
  expect((await ausDemLagerbuch).status()).toBe(200);
  await expect(page.locator("[data-rolle='melden-fertig']")).toContainText("Danke, ist gemeldet");
  // „Abmelden“ beendet beide Sitzungen: danach ist der Weg auf beiden Hosts zu.
  await page.locator("[data-rolle='abmelden']").click();
  await page.waitForURL((u) => u.hostname === "lagerbuch.localtest.me");
  expect((await page.context().cookies(FAHRZEUGE)).filter((c) => c.name === "fahrzeuge_technik")).toEqual([]);
  await page.goto(lagerbuchUrl("/helfer/mangel"));
  await expect(page.locator("[data-rolle='mangel-ort']")).toHaveCount(0);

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
  await telefon.getByRole("checkbox", { name: "Anderer Schaden", exact: true }).check();
  await telefon.locator("[data-rolle='weiter']").click();
  await telefon.locator("[data-rolle='beschreibung']").fill(`E2E Sitzbezug gerissen ${BESCHREIBUNG}`);
  await telefon.getByRole("radio", { name: "Ja", exact: true }).click();
  // Der Name bleibt frei.
  await expect(telefon.getByLabel("Dein Name (freiwillig)")).toHaveValue("");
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

test("Hallenplan: Stellplatz zeichnen, Fahrzeug von Platz zu Platz ziehen, Akte und Hallentafel zeigen es mit und ohne Anmeldung (IDA-492, IDA-497)", async ({ page, browser }) => {
  const platz = `E2E ${Date.now() % 100_000}`;
  const HALLE = "standort=Bad+Bevensen";
  /** Schrittweise mit der Maus (Falle 11), von Mitte zu Mitte oder um einen Weg. */
  const ziehe = async (von: Locator, nach: Locator | { x: number; y: number }) => {
    const mitte = async (l: Locator) => { const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const a = await mitte(von);
    const z = "x" in nach ? { x: a.x + nach.x, y: a.y + nach.y } : await mitte(nach);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + z.x) / 2, (a.y + z.y) / 2, { steps: 6 });
    await page.mouse.move(z.x, z.y, { steps: 6 });
    await page.mouse.up();
  };
  await devLogin(page, { host: "fahrzeuge.localtest.me", groups: "fahrzeuge-admin" });
  await page.goto(`${FAHRZEUGE}/hallenplan?${HALLE}`);
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Grundriss bearbeiten" }));
  const editor = page.locator("[data-rolle='plan-editor']");

  // Werkzeug wählen, Stelle in der Halle antippen: der Platz steht da und ist ausgewählt.
  await editor.locator("[data-werkzeug='platz']").click();
  const halle = (await editor.locator("[data-teil='halle']").boundingBox())!;
  await page.mouse.click(halle.x + halle.width * 0.55, halle.y + halle.height * 0.5);
  await page.locator("#hp-name").fill(platz);
  await page.locator("#hp-laenge").fill("6,5");
  await page.locator("#hp-hoehe").fill("3,5");
  const gezeichnet = editor.locator("[data-teil='platz']").filter({ hasText: platz });
  const vorher = (await gezeichnet.boundingBox())!;
  await ziehe(gezeichnet, { x: 120, y: 0 });
  await expect.poll(async () => (await gezeichnet.boundingBox())!.x - vorher.x).toBeGreaterThan(90);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => Math.abs((await gezeichnet.boundingBox())!.x - vorher.x)).toBeLessThan(2);
  await klickeWennRuhig(editor.getByRole("button", { name: "Speichern", exact: true }));
  await expect(page.getByText("Grundriss gespeichert.")).toBeVisible();
  await expect(editor).toHaveCount(0);

  // Zuordnen ohne Zeichnen: das zu lange Fahrzeug aus der Liste auf den neuen Platz ziehen.
  const teil = page.locator("[data-teil='platz']").filter({ hasText: platz });
  const karte = page.locator(`[data-fahrzeug='${E2E_TECHNIK_FAHRZEUG_ID}']`);
  await karte.scrollIntoViewIfNeeded();
  await ziehe(karte, teil);
  await expect(page.getByText(new RegExp(`99-65-1 steht auf ${platz}`))).toBeVisible();
  await page.reload();
  await warteAufGestreamteInhalte(page);
  await expect(teil).toContainText("99-65-1");
  await expect(teil).toContainText("0,5 m zu lang");

  // Antippen öffnet die Auswahl; sie führt gesondert, was nicht passt.
  await klickeWennRuhig(teil);
  await page.locator("[data-rolle='platz-wahl'] .ant-select").click();
  await expect(page.locator(".ant-select-dropdown:visible").getByText("Passt nicht", { exact: true })).toBeVisible();

  // Die Akte zeigt den Platz und gibt ihn frei.
  await page.goto(`${FAHRZEUGE}/fahrzeug/${E2E_TECHNIK_FAHRZEUG_ID}`);
  await warteAufGestreamteInhalte(page);
  await expect(page.locator("[data-karte='stellplatz']")).toContainText(platz);

  // Die Hallentafel ohne Anmeldung: was der Bildschirm zeigt, steht am Link (IDA-502), seine Adresse bleibt gleich.
  await page.goto(`${FAHRZEUGE}/tafel`);
  await warteAufGestreamteInhalte(page);
  await page.getByLabel("Neuer Link").fill(`Hallenplan ${platz}`);
  await klickeWennRuhig(page.getByRole("button", { name: "Link anlegen" }));
  const adresse = (await page.getByTestId("neuer-hallenlink").textContent())!;
  const bildschirm = await browser.newContext();
  const schirm = await bildschirm.newPage();
  await schirm.goto(adresse);
  await expect(schirm.getByRole("heading", { name: "Fahrzeuge · Termine" })).toBeVisible();
  await page.getByLabel(`Ansichten für Hallenplan ${platz}`).click();
  await page.locator(".ant-select-dropdown:visible").getByTitle("Halle Bad Bevensen").click();
  await page.locator(".ant-select-dropdown:visible").getByTitle("Termine").click();
  await expect.poll(async () => (await schirm.goto(adresse), schirm.locator("main").getAttribute("data-ansicht"))).not.toBe("termine");
  await schirm.setViewportSize({ width: 1920, height: 1080 });
  await schirm.goto(adresse);
  await expect(schirm.getByRole("heading", { name: "Fahrzeughalle Bad Bevensen" })).toBeVisible();
  await expect(schirm.locator("main").locator("a, button")).toHaveCount(0);
  for (const [width, height] of [[1920, 1080], [1280, 720], [1080, 1920]]) {
    await schirm.setViewportSize({ width, height });
    expect(await schirm.evaluate(() => [document.documentElement.scrollHeight <= innerHeight, document.documentElement.scrollWidth <= innerWidth])).toEqual([true, true]);
    const plan = (await schirm.locator("[data-rolle='grundriss']").boundingBox())!;
    expect(plan.y + plan.height).toBeLessThanOrEqual(height);
    expect(plan.x + plan.width).toBeLessThanOrEqual(width);
  }
  await expect(schirm.locator("[data-teil='platz']").filter({ hasText: platz })).toContainText("99-65-1");
  expect((await schirm.goto(`${FAHRZEUGE}/hallentafel?${HALLE}`))?.status()).toBe(404);
  await bildschirm.close();

  // Eine große Halle in einem Zug: am Rand zoomt der Ausschnitt hinaus, bis sie über 50 m misst (IDA-498).
  await page.goto(`${FAHRZEUGE}/hallenplan?${HALLE}`);
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Weitere Halle" }));
  await klickeWennRuhig(editor.getByRole("button", { name: "Leer anfangen" }));
  const brett = (await editor.locator("[data-rolle='leinwand']").boundingBox())!;
  await page.mouse.move(brett.x + 80, brett.y + 80);
  await page.mouse.down();
  await page.mouse.move(brett.x + brett.width / 2, brett.y + brett.height / 2, { steps: 5 });
  await page.mouse.move(brett.x + brett.width - 4, brett.y + brett.height - 60, { steps: 5 });
  await expect.poll(async () => Number((await editor.locator("[data-rolle='mass']").textContent())!.split(",")[0])).toBeGreaterThan(50);
  await page.mouse.up();
  // Der Griff sitzt danach am Rand; auch von dort geht es weiter.
  const griff = (await editor.locator("[data-griff='o']").boundingBox())!;
  await page.mouse.move(griff.x + griff.width / 2, griff.y + griff.height / 2);
  await page.mouse.down();
  await page.mouse.move(brett.x + brett.width + 20, griff.y + griff.height / 2, { steps: 4 });
  await expect.poll(async () => Number((await editor.locator("[data-rolle='mass']").textContent())!.split(",")[0])).toBeGreaterThan(80);
  await page.mouse.up();
  await klickeWennRuhig(editor.getByRole("button", { name: "Abbrechen", exact: true }));
  await page.getByRole("button", { name: "Verwerfen" }).click();
  await expect(editor).toHaveCount(0);

  // Eine zweite Halle aus der Startvorlage, danach wieder weg.
  await page.goto(`${FAHRZEUGE}/hallenplan?${HALLE}`);
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Weitere Halle" }));
  await klickeWennRuhig(editor.getByRole("button", { name: "Übernehmen" }));
  // Ein Tor bekommt einen Namen, eine Tür dreht sich in ihrer Wand (IDA-501); beides steht danach im Plan.
  await editor.locator("[data-teil='tor']").first().click();
  await page.locator("#hp-name").fill("Ausfahrt Nord");
  await editor.locator("[data-werkzeug='tuer']").click();
  const neueHalle = (await editor.locator("[data-teil='halle']").boundingBox())!;
  await page.mouse.click(neueHalle.x + neueHalle.width / 2, neueHalle.y);
  await expect(editor.locator("[data-seite='s']")).toHaveCount(1);
  for (let i = 0; i < 3; i++) await editor.getByRole("button", { name: "Drehen" }).click();
  await expect(editor.locator("[data-seite='n'][data-ende='anderes']")).toHaveCount(1);
  await klickeWennRuhig(editor.getByRole("button", { name: "Speichern", exact: true }));
  await expect(page.getByRole("radio", { name: "Halle 2" })).toBeChecked();
  await expect(page.locator("[data-teil='tor']")).toHaveCount(4);
  await expect(page.locator("[data-teil='tor']").filter({ hasText: "Ausfahrt Nord" })).toBeVisible();
  await expect(page.locator("[data-seite='n'][data-ende='anderes']")).toHaveCount(1);
  await klickeWennRuhig(page.getByRole("button", { name: "Grundriss bearbeiten" }));
  await klickeWennRuhig(editor.getByRole("button", { name: "Halle löschen" }));
  await page.getByRole("dialog", { name: "Halle 2 löschen?" }).getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByRole("radio", { name: "Halle 2" })).toHaveCount(0);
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
