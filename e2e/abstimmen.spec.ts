import { devices, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { devLogin, E2E_PORT, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import { cloudTauglichUse } from "./helpers/cloud";

/**
 * MODUL ABSTIMMEN im echten Browser: eine geheime Wahl von Anlegen bis Ergebnisbild und eine Umfrage von
 * Baukasten bis Auswertung.
 *
 * Sicherer Kontext: Stimmzettel, Auszählschlüssel und Auszählung laufen über WebCrypto, und `crypto.subtle`
 * gibt es nur in einem sicheren Kontext. `http://*.localtest.me` ist keiner — ohne den Startschalter bliebe
 * „Wahl öffnen“ gesperrt (`OHNE_KRYPTO`). Im Betrieb läuft die Suite über HTTPS; der Schalter stellt genau
 * das für den Modulhost nach, und der Test sichert es zu, statt es vorauszusetzen. `channel: "chromium"` wie
 * in `einsatzbuch-reader.spec.ts`: die Headless-Shell übergeht den Schalter still. Durch `cloudTauglichUse`,
 * damit die Cloud-Session ihren Browser behält (DRK-503).
 *
 * Telefon: Stimmabgabe und Umfrage laufen in einem eigenen Kontext im Format „iPhone 13“ (Viewport, Touch,
 * Pixeldichte), ohne Sitzung — wie auf dem Handy einer Teilnehmerin. Der Browser bleibt Chromium.
 */
const HOST = "abstimmen.localtest.me";
const BASIS = `http://${HOST}:${E2E_PORT}`;
const url = (p: string) => `${BASIS}${p}`;
test.use(cloudTauglichUse({ channel: "chromium", launchOptions: { args: [`--unsafely-treat-insecure-origin-as-secure=${BASIS}`] } }));

/** „iPhone 13“ ohne `defaultBrowserType` — der Kontext entsteht im laufenden Chromium. */
const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 13"];
const TELEFON = { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch };

async function telefon(browser: Browser): Promise<BrowserContext> {
  return browser.newContext(TELEFON);
}

async function sichererKontext(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.isSecureContext && typeof crypto.subtle === "object")).toBe(true);
}

/** Öffnet eine öffentliche Seite und wartet, bis sie hydriert ist — sonst geht ein Tipp am React-Handler vorbei. */
async function oeffneOeffentlich(page: Page, adresse: string): Promise<void> {
  expect((await page.goto(adresse))?.status()).toBe(200);
  await page.waitForLoadState("networkidle");
}

/**
 * Löscht über die Rückfrage, ohne dass der Server die gelöschte Seite als 404 rendert (IDA-471): mit
 * `revalidatePath` trug die Antwort der Lösch-Aktion den neu gerenderten Baum der Seite, die es nicht mehr gibt.
 * Sichtbar wurde er nicht (Aktion und Wechsel zur Liste laufen in einem Übergang), deshalb prüft der Test die Antwort.
 */
async function loescheOhne404(page: Page, bestaetigen: () => Promise<void>, liste: RegExp): Promise<void> {
  const aktion = page.waitForResponse((r) => r.request().method() === "POST" && "next-action" in r.request().headers());
  await bestaetigen();
  const antwort = await aktion;
  expect(antwort.status()).toBe(200);
  expect(await antwort.text()).not.toContain("Diese Seite gibt es hier nicht.");
  await page.waitForURL(liste);
  await warteAufGestreamteInhalte(page);
}

/** Wählt auf einem Stimmzettel (mehr Kandidierende als Plätze) einen Namen. */
async function waehle(page: Page, name: string): Promise<void> {
  await page.locator("label", { hasText: name }).click();
  await expect(page.getByRole("checkbox", { name: new RegExp(name) })).toBeChecked();
}

test("geheime Wahl: anlegen, öffnen, drei Stimmen am Telefon (eine ohne Antwort), Code doppelt, schließen, auszählen, Ergebnisbild", async ({ browser, page }) => {
  // Ein langer Lauf: Anlegen bis Ergebnisbild, mit drei Telefonen und Neuladen (IDA-469).
  test.setTimeout(180_000);
  const titel = `Jugendsprecher:in e2e ${Date.now()}`;
  await devLogin(page, { host: HOST, groups: "abstimmen-nutzer", callbackPath: "/wahlen/neu" });

  // 1. Anlegen: drei Kandidierende, ein Platz.
  expect((await page.goto(url("/wahlen/neu")))?.status()).toBe(200);
  await warteAufGestreamteInhalte(page);
  await page.getByLabel("Titel").fill(titel);
  await page.getByLabel("Name 1").fill("Anna Albers");
  await klickeWennRuhig(page.getByRole("button", { name: "Person hinzufügen" }));
  await page.getByLabel("Name 2").fill("Ben Brandt");
  await page.getByRole("button", { name: "Person hinzufügen" }).click();
  await page.getByLabel("Name 3").fill("Clara Conrad");
  await page.getByRole("button", { name: "Wahl anlegen" }).click();
  await page.waitForURL(/\/wahlen\/[0-9a-f-]{36}$/);
  const wahlId = new URL(page.url()).pathname.split("/").pop()!;
  await sichererKontext(page);

  // 2. Öffnen: der Auszählschlüssel steht im Dialog; gelesen wird er dort, wie ihn eine Wahlleitung kopiert.
  await klickeWennRuhig(page.locator("[data-rolle='wahl-oeffnen']"));
  const dialog = page.getByRole("dialog", { name: "Wahl öffnen" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Wie viele dürfen abstimmen?").fill("4");
  const schluessel = (await dialog.locator("[data-rolle='auszaehlschluessel']").textContent())!.trim();
  expect(schluessel).toMatch(/^ABST1\.[A-Za-z0-9_-]+$/);
  const abdruck = (await dialog.locator("[data-rolle='fingerabdruck']").textContent())!.trim();
  expect(abdruck).toMatch(/^[A-Z0-9_-]{6}$/);
  // Das Häkchen „gesichert“ geht erst, wenn DIESER Schlüssel gesichert wurde.
  const gesichert = dialog.getByRole("checkbox", { name: /Auszählschlüssel gesichert/ });
  await expect(gesichert).toBeDisabled();
  const [datei] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "Als Datei sichern" }).click(),
  ]);
  expect(datei.suggestedFilename()).toContain(abdruck);
  await gesichert.check();
  await dialog.locator("[data-rolle='wahl-oeffnen-bestaetigen']").click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("[data-row-key='4']")).toBeVisible();

  const codeLink = async (nummer: number) =>
    (await page.locator(`[data-row-key='${nummer}']`).getByText(/\/w#/).textContent())!.trim();
  const link1 = await codeLink(1);
  const link2 = await codeLink(2);
  const link3 = await codeLink(3);
  const link4 = await codeLink(4);
  // Der Code steht im Fragment: kein Request trägt ihn in Pfad oder Query (IDA-465).
  expect(link1.startsWith(`${BASIS}/w#`)).toBe(true);
  expect(link1.slice(BASIS.length)).toMatch(/^\/w#[0-9A-Z-]+$/);
  const codes = [link1, link2, link3, link4].map((l) => l.slice(`${BASIS}/w#`.length));

  // 3. Zwei Stimmen am Telefon. Ein zweites Gerät hat Code 1 schon offen, bevor die erste Stimme fällt.
  //    Jeder Request des Telefons wird mitgeschrieben: was der Server davon sieht (Adresse ohne Fragment, Köpfe),
  //    darf keinen der Codes enthalten — in keiner Schreibweise.
  const handy = await telefon(browser);
  const gesehen: string[] = [];
  handy.on("request", (r) => {
    const u = new URL(r.url());
    gesehen.push(`${r.method()} ${u.origin}${u.pathname}${u.search} ${JSON.stringify(r.headers())}`);
  });
  const erstes = await handy.newPage();
  const zweitesGeraet = await handy.newPage();
  await oeffneOeffentlich(erstes, link1);
  await oeffneOeffentlich(zweitesGeraet, link1);
  await sichererKontext(erstes);
  await expect(erstes.getByRole("heading", { name: titel })).toBeVisible();
  // Das Fragment hat die Adresszeile schon verlassen.
  expect(erstes.url()).toBe(url("/w"));
  await waehle(erstes, "Anna Albers");
  await erstes.getByRole("button", { name: "Stimme abgeben" }).click();
  await expect(erstes.getByRole("dialog")).toContainText("Anna Albers");
  await erstes.getByRole("button", { name: "Ja, abgeben" }).click();
  await expect(erstes.getByRole("heading", { name: "Deine Stimme ist gezählt." })).toBeVisible();
  // Neu laden und Zurück nach der Abgabe: der Code ist weg, kein Stimmzettel, keine Abweisung (IDA-469).
  await erstes.reload();
  await erstes.waitForLoadState("networkidle");
  await expect(erstes.getByRole("heading", { name: "Wahlcode eingeben" })).toBeVisible();
  await expect(erstes.getByLabel("Wahlcode")).toHaveValue("");
  await erstes.goBack();
  await erstes.goForward();
  expect(erstes.url()).toBe(url("/w"));
  await expect(erstes.getByRole("button", { name: "Stimme abgeben" })).toHaveCount(0);
  await expect(erstes.getByRole("heading", { name: "Dieser Code wurde schon benutzt." })).toHaveCount(0);

  const zweites = await handy.newPage();
  await oeffneOeffentlich(zweites, link2);
  await waehle(zweites, "Anna Albers");
  await zweites.getByRole("button", { name: "Stimme abgeben" }).click();
  await zweites.getByRole("button", { name: "Ja, abgeben" }).click();
  await expect(zweites.getByRole("heading", { name: "Deine Stimme ist gezählt." })).toBeVisible();

  // 4. Code 1 noch einmal: das zweite Gerät schickt ab und wird abgewiesen; ein neuer Aufruf zeigt es gleich.
  await waehle(zweitesGeraet, "Ben Brandt");
  await zweitesGeraet.getByRole("button", { name: "Stimme abgeben" }).click();
  await zweitesGeraet.getByRole("button", { name: "Ja, abgeben" }).click();
  await expect(zweitesGeraet.getByRole("heading", { name: "Dieser Code wurde schon benutzt." })).toBeVisible();
  const drittes = await handy.newPage();
  await oeffneOeffentlich(drittes, link1);
  await expect(drittes.getByRole("heading", { name: "Dieser Code wurde schon benutzt." })).toBeVisible();

  // Code 3 von Hand, abgetippt in Kleinbuchstaben ohne Bindestriche: der Stimmzettel öffnet, die Adresse bleibt `/w`.
  const getippt = await handy.newPage();
  await oeffneOeffentlich(getippt, url("/w"));
  await getippt.getByLabel("Wahlcode").fill(codes[2].toLowerCase().replace(/-/g, ""));
  await getippt.getByRole("button", { name: "Weiter" }).click();
  await expect(getippt.getByRole("heading", { name: titel })).toBeVisible();
  expect(getippt.url()).toBe(url("/w"));

  // Verlorene Antwort: die Stimme erreicht den Server, die Antwort nicht. Danach neu laden und den Code noch einmal
  // eintippen — die Seite erkennt ihn wieder und beruhigt, statt „schon benutzt“ zu melden (IDA-469).
  const verloren = await handy.newPage();
  await oeffneOeffentlich(verloren, link4);
  await waehle(verloren, "Ben Brandt");
  await verloren.getByRole("button", { name: "Stimme abgeben" }).click();
  await verloren.route(
    url("/w"),
    async (route) => {
      expect((await route.fetch()).status()).toBe(200);
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await verloren.getByRole("button", { name: "Ja, abgeben" }).click();
  await expect(verloren.getByRole("alert").filter({ hasText: "Wir wissen nicht, ob deine Stimme angekommen ist." })).toBeVisible();
  await verloren.reload();
  await verloren.waitForLoadState("networkidle");
  await verloren.getByLabel("Wahlcode").fill(codes[3]);
  await verloren.getByRole("button", { name: "Weiter" }).click();
  await expect(verloren.getByRole("heading", { name: /sehr wahrscheinlich schon angekommen/ })).toBeVisible();
  await expect(verloren.getByText("Dieser Code wurde schon benutzt.")).toHaveCount(0);
  await handy.close();

  const verraeterisch = codes.flatMap((c) => [c, c.replace(/-/g, "")]).map((c) => c.toLowerCase());
  expect(gesehen.some((g) => g.includes("POST") && g.includes(`${BASIS}/w `))).toBe(true);
  for (const g of gesehen) {
    for (const c of verraeterisch) expect(g.toLowerCase(), g).not.toContain(c);
  }

  // Ein alter Link `/w/<CODE>` (schon gedruckte Zettel) landet im Browser auf `/w#<CODE>` und öffnet den Stimmzettel.
  const altesHandy = await telefon(browser);
  const alt = await altesHandy.newPage();
  expect((await alt.goto(url(`/w/${codes[2]}`)))?.status()).toBe(200);
  await alt.waitForURL((u) => u.pathname === "/w" && u.hash === "");
  await expect(alt.getByRole("heading", { name: titel })).toBeVisible();
  await altesHandy.close();

  // 5. Schließen.
  await page.reload();
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Wahl schließen" }));
  const rueckfrage = page.getByRole("dialog").filter({ hasText: "Wahl schließen?" });
  await expect(rueckfrage).toContainText("3 Stimmen liegen in der Urne");
  await rueckfrage.getByRole("button", { name: "Schließen", exact: true }).click();

  // 6. Auszählen mit dem Schlüssel aus dem Dialog.
  await expect(page.locator("[data-rolle='erwarteter-schluessel']")).toContainText(abdruck);
  await page.getByLabel("Auszählschlüssel").fill(schluessel);
  await page.locator("[data-rolle='auszaehlen-start']").click();

  const ergebnis = page.getByRole("region", { name: "Ergebnis" });
  await expect(ergebnis).toBeVisible({ timeout: 30_000 });
  await expect(ergebnis).toContainText("3 von 4");
  const anna = ergebnis.getByRole("listitem").filter({ hasText: "Anna Albers" });
  await expect(anna).toContainText("gewählt");
  await expect(ergebnis.getByRole("listitem").filter({ hasText: "Ben Brandt" })).not.toContainText("gewählt");
  // Drei Stimmen liegen an der Grenze (`WENIGE_STIMMEN_GRENZE`): kein Hinweis auf erahnbare Stimmen.
  await expect(ergebnis.getByRole("note").filter({ hasText: "Bei so wenigen Stimmen" })).toHaveCount(0);

  // 7. Das Ergebnisbild mit der Sitzung der Verwaltung.
  const bild = await page.request.get(url(`/wahlen/${wahlId}/ergebnis.png`));
  expect(bild.status()).toBe(200);
  expect(bild.headers()["content-type"]).toContain("image/png");
  expect((await bild.body()).subarray(0, 4).toString("hex")).toBe("89504e47");

  // 7b. Öffentliches Ergebnis an und wieder aus: der Bildoptimierer von Next gibt das Bild nie her (IDA-518). Er
  //     hielte es trotz `no-store` mindestens vier Stunden vor, auch wenn die Route selbst längst 404 antwortet.
  const schalter = page.getByRole("switch", { name: "Ergebnis über einen Link ohne Anmeldung zeigen" });
  const zeichen = page.getByText(new RegExp(`^${BASIS}/ergebnis/`));
  await klickeWennRuhig(schalter);
  await expect(schalter).toBeChecked();
  const bildpfad = `/m/abstimmen${new URL((await zeichen.first().innerText()).trim()).pathname}/bild.png`;
  const optimierer = url(`/_next/image?url=${encodeURIComponent(bildpfad)}&w=1200&q=75`);
  expect((await page.request.get(url(bildpfad))).status()).toBe(200);
  expect((await page.request.get(optimierer)).status()).toBe(404);
  await klickeWennRuhig(schalter);
  await expect(schalter).not.toBeChecked();
  await expect.poll(async () => (await page.request.get(url(bildpfad))).status()).toBe(404);
  expect((await page.request.get(optimierer)).status()).toBe(404);

  // 8. Löschen nach der Auszählung: die Rückfrage nennt das Ergebnis und bietet vorher das Ergebnisbild an (IDA-471).
  await klickeWennRuhig(page.getByRole("button", { name: "Wahl löschen" }));
  const loeschfrage = page.getByRole("dialog").filter({ hasText: "Wahl löschen?" });
  await expect(loeschfrage).toContainText("mit Ergebnis und Stimmzetteln unwiderruflich");
  await expect(loeschfrage.getByRole("link", { name: "Ergebnisbild herunterladen" })).toHaveAttribute("href", /ergebnis\.png$/);
  await loescheOhne404(page, () => loeschfrage.getByRole("button", { name: "Löschen", exact: true }).click(), /\/wahlen$/);
  await expect(page.getByRole("link", { name: titel })).toHaveCount(0);
  expect((await page.goto(url(`/wahlen/${wahlId}`)))?.status()).toBe(404);
  expect((await page.request.get(url(`/wahlen/${wahlId}/ergebnis.png`))).status()).toBe(404);
});

test("Umfrage: bauen, öffnen, am Telefon beantworten, Auswertung zeigt die Antwort", async ({ browser, page }) => {
  const titel = `Rückblick e2e ${Date.now()}`;
  await devLogin(page, { host: HOST, groups: "abstimmen-nutzer", callbackPath: "/umfragen" });
  expect((await page.goto(url("/umfragen")))?.status()).toBe(200);
  await warteAufGestreamteInhalte(page);

  // 1. Anlegen: sofort ein Entwurf, der Baukasten rendert unter dem echten Server (Fallen 1, 6, 9).
  await klickeWennRuhig(page.locator("[data-rolle='umfrage-anlegen']"));
  await page.waitForURL(/\/umfragen\/[^/]+$/);
  const umfrageId = new URL(page.url()).pathname.split("/").pop()!;
  expect((await page.reload())?.status()).toBe(200);
  await page.waitForLoadState("networkidle");

  await page.locator("#umfrage-titel").fill(titel);
  const karten = page.locator("[data-rolle='frage-karte']");
  const erste = karten.nth(0);
  await erste.locator("[data-rolle='frage-titel']").fill("Wie war der Abend?");
  await erste.locator("[data-rolle='option-text']").nth(0).fill("Gut");
  await erste.locator("[data-rolle='option-text']").nth(0).press("Enter");
  await expect(erste.locator("[data-rolle='option-text']").nth(1)).toBeFocused();
  await page.keyboard.type("Geht so");
  await expect(erste.locator("[data-rolle='option-text']").nth(1)).toHaveValue("Geht so");

  // 2. Zweite Frage über die Artwahl. Nach dem Schließen steht der Fokus in der neuen Karte, und Tippen
  //    landet dort — nicht am Knopf „Frage hinzufügen“ (Falle 24, `ArtWahl`: focusTriggerAfterClose).
  await page.locator("[data-rolle='frage-hinzufuegen']").click();
  await page.getByRole("dialog", { name: "Frage hinzufügen" }).locator("[data-rolle='art-kachel'][data-art='kurztext']").click();
  await expect(karten).toHaveCount(2);
  const zweite = karten.nth(1);
  await expect(zweite.locator("[data-rolle='frage-titel']")).toBeFocused();
  await page.keyboard.type("Was wünschst du dir?");
  await expect(page.getByRole("dialog", { name: "Frage hinzufügen" })).toBeHidden();
  await expect(zweite.locator("[data-rolle='frage-titel']")).toHaveValue("Was wünschst du dir?");
  await expect(zweite.locator("[data-rolle='frage-titel']")).toBeFocused();
  await zweite.locator("[data-rolle='pflicht']").click();
  await expect(zweite.locator("[data-rolle='pflicht']")).toBeChecked();

  const speicherstatus = page.locator("[data-rolle='speicherstatus']");
  await expect(speicherstatus).toHaveAttribute("data-status", "gespeichert", { timeout: 15_000 });

  // 3. Öffnen und den Link aus „Teilen“ lesen.
  await page.locator("[data-rolle='umfrage-oeffnen']").click();
  await expect(page.locator("[data-rolle='umfrage-schliessen']")).toBeVisible();
  await page.getByRole("button", { name: "Teilen" }).click();
  const link = await page.getByLabel("Link zur Umfrage").inputValue();
  expect(link.startsWith(`${BASIS}/u/`)).toBe(true);
  expect(link.slice(BASIS.length)).toMatch(/^\/u\/[^/]+$/);
  await page.keyboard.press("Escape");

  // 4. Am Telefon: erst ohne Pflichtantwort (abgelehnt, mit Meldung an der Frage), dann vollständig.
  const handy = await telefon(browser);
  const t = await handy.newPage();
  await oeffneOeffentlich(t, link);
  await expect(t.getByRole("heading", { name: titel })).toBeVisible();
  await t.locator("label", { hasText: "Gut" }).click();
  await t.getByRole("button", { name: "Antworten absenden" }).click();
  await expect(t.getByText("Bitte beantworte diese Frage.")).toBeVisible();
  await expect(t.getByLabel("Was wünschst du dir?")).toBeFocused();
  await t.getByLabel("Was wünschst du dir?").fill("Mehr Übungen draußen");
  await t.getByRole("button", { name: "Antworten absenden" }).click();
  await expect(t.getByRole("heading", { name: "Deine Antworten sind angekommen." })).toBeVisible();
  await handy.close();

  // 5. Auswertung.
  //    Erst per Klick aus der Umfrage-Seite (nach dem Neuladen steht die Antwortzahl im Knopf) …
  expect((await page.goto(url(`/umfragen/${umfrageId}`)))?.status()).toBe(200);
  await warteAufGestreamteInhalte(page);
  const zugang = page.locator("[data-rolle='auswertung']");
  await expect(zugang).toHaveText("Auswertung (1 Antwort)");
  await klickeWennRuhig(zugang);
  await page.waitForURL(/\/umfragen\/[^/]+\/auswertung$/);
  await warteAufGestreamteInhalte(page);
  //    … und einmal aus der Liste über die Antwortzahl.
  expect((await page.goto(url("/umfragen")))?.status()).toBe(200);
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.locator(`[data-rolle='auswertung-link'][href$='/umfragen/${umfrageId}/auswertung']`).locator('visible=true'));
  await page.waitForURL(new RegExp(`/umfragen/${umfrageId}/auswertung$`));
  await warteAufGestreamteInhalte(page);
  await expect(page.getByText("1 Antwort", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("note")).toContainText("Bei so wenigen Antworten");
  await expect(page.getByRole("list", { name: "Antworten, durchmischt" })).toContainText("Mehr Übungen draußen");
  const mappe = await page.request.get(url(`/umfragen/${umfrageId}/export.xlsx`));
  expect(mappe.status()).toBe(200);

  // 6. Löschen über die Rückfrage, ohne 404-Zwischenstand (IDA-471).
  expect((await page.goto(url(`/umfragen/${umfrageId}`)))?.status()).toBe(200);
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Umfrage löschen" }));
  const loeschfrage = page.getByRole("dialog").filter({ hasText: "Umfrage löschen?" });
  await expect(loeschfrage).toContainText("mit 1 Antwort unwiderruflich");
  await loescheOhne404(page, () => loeschfrage.getByRole("button", { name: "Löschen", exact: true }).click(), /\/umfragen$/);
  await expect(page.getByRole("link", { name: titel })).toHaveCount(0);
  expect((await page.goto(url(`/umfragen/${umfrageId}`)))?.status()).toBe(404);
});

test("Wahl löschen: Entwurf anlegen, löschen, nicht mehr in der Liste", async ({ page }) => {
  const titel = `Testentwurf e2e ${Date.now()}`;
  await devLogin(page, { host: HOST, groups: "abstimmen-nutzer", callbackPath: "/wahlen/neu" });
  expect((await page.goto(url("/wahlen/neu")))?.status()).toBe(200);
  await warteAufGestreamteInhalte(page);
  await page.getByLabel("Titel").fill(titel);
  await page.getByLabel("Name 1").fill("Anna Albers");
  await page.getByRole("button", { name: "Wahl anlegen" }).click();
  await page.waitForURL(/\/wahlen\/[0-9a-f-]{36}$/);
  const wahlId = new URL(page.url()).pathname.split("/").pop()!;

  await klickeWennRuhig(page.getByRole("button", { name: "Wahl löschen" }));
  const rueckfrage = page.getByRole("dialog").filter({ hasText: "Wahl löschen?" });
  await expect(rueckfrage).toContainText("unwiderruflich");
  await loescheOhne404(page, async () => {
    await rueckfrage.getByRole("button", { name: "Löschen", exact: true }).click();
    // Die Meldung kommt vor dem Wechsel zur Liste (und hält 3 s — `next dev` übersetzt die Liste u. U. länger).
    await expect(page.getByText("Wahl gelöscht.")).toBeVisible();
  }, /\/wahlen$/);
  await expect(page.getByRole("link", { name: titel })).toHaveCount(0);
  expect((await page.goto(url(`/wahlen/${wahlId}`)))?.status()).toBe(404);
});
