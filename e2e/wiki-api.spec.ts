import { expect, test } from "@playwright/test";
import { devLogin, E2E_PORT, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import { WIKI_E2E_BEREICH, WIKI_E2E_INTERN, WIKI_E2E_SCHLUESSEL, WIKI_E2E_SEITEN, WIKI_E2E_TOKEN, WIKI_HOST } from "./helpers/wiki";

/**
 * Wiki, HTTP-API `/api/v1` mit Schlüssel und die Seite „Schnittstellen“ (WIKI-5). Daten aus `e2e/seed-wiki.ts`;
 * was ein Test anlegt, trägt einen Zeitstempel im Titel, damit Wiederholungen gegen dieselbe Datenbank laufen.
 */
const url = (p: string) => `http://${WIKI_HOST}:${E2E_PORT}${p}`;
const api = (p: string) => url(`/api/v1${p}`);
const mit = (schluessel: string, mehr: Record<string, string> = {}) => ({ authorization: `Bearer ${schluessel}`, ...mehr });

test("ohne Anmeldung: Schlüssel prüfen, lesen, anlegen, ändern mit Revision, Konflikt, löschen", async ({ request }) => {
  // Warmlauf ohne Schlüssel (Falle 10), zugleich die Gegenprobe.
  const ohne = await request.get(api("/bereiche"));
  expect(ohne.status()).toBe(401);
  expect((await ohne.json()).error.code).toBe("schluessel_ungueltig");

  const bereiche = await (await request.get(api("/bereiche"), { headers: mit(WIKI_E2E_SCHLUESSEL.lesen) })).json();
  expect(bereiche.bereiche).toEqual([expect.objectContaining({ id: WIKI_E2E_BEREICH.id, schreibbar: false })]);
  expect((await request.get(api(`/bereiche/${WIKI_E2E_INTERN.id}/seiten`), { headers: mit(WIKI_E2E_SCHLUESSEL.lesen) })).status()).toBe(404);
  expect((await request.get(api(`/seiten/${WIKI_E2E_SEITEN.intern.id}`), { headers: mit(WIKI_E2E_SCHLUESSEL.schreiben) })).status()).toBe(404);

  const seite = await request.get(api(`/seiten/${WIKI_E2E_SEITEN.start.id}?format=html`), { headers: mit(WIKI_E2E_SCHLUESSEL.lesen) });
  expect(seite.status()).toBe(200);
  const s = await seite.json();
  expect(s.html).toContain("<table");
  expect(JSON.stringify(s)).not.toContain("Seed-Rolle");

  const treffer = await (await request.get(api("/suche?q=TMO"), { headers: mit(WIKI_E2E_SCHLUESSEL.lesen) })).json();
  expect(treffer.treffer.map((t: { seite_id: string }) => t.seite_id)).toContain(WIKI_E2E_SEITEN.start.id);

  const verboten = await request.post(api(`/bereiche/${WIKI_E2E_BEREICH.slug}/seiten`), { headers: mit(WIKI_E2E_SCHLUESSEL.lesen), data: { titel: "Nein" } });
  expect(verboten.status()).toBe(403);

  const titel = `API e2e ${Date.now()}`;
  const neu = await request.post(api(`/bereiche/${WIKI_E2E_BEREICH.slug}/seiten`), {
    headers: mit(WIKI_E2E_SCHLUESSEL.schreiben), data: { titel, markdown: "Erste Fassung", eltern_id: WIKI_E2E_SEITEN.start.id },
  });
  expect(neu.status()).toBe(201);
  const n = await neu.json();
  expect(neu.headers()["location"]).toBe(`/api/v1/seiten/${n.id}`);

  const ohneRevision = await request.put(api(`/seiten/${n.id}`), { headers: mit(WIKI_E2E_SCHLUESSEL.schreiben), data: { markdown: "x" } });
  expect(ohneRevision.status()).toBe(428);
  const zwei = await request.put(api(`/seiten/${n.id}`), { headers: mit(WIKI_E2E_SCHLUESSEL.schreiben, { "if-match": '"1"' }), data: { markdown: "Zweite Fassung" } });
  expect(zwei.status()).toBe(200);
  expect(zwei.headers()["etag"]).toBe('"2"');
  const konflikt = await request.put(api(`/seiten/${n.id}`), { headers: mit(WIKI_E2E_SCHLUESSEL.schreiben, { "if-match": '"1"' }), data: { markdown: "Alt" } });
  expect(konflikt.status()).toBe(409);
  expect((await konflikt.json()).error.revision).toBe(2);

  // Die neue Seite steht sofort im Freigabelink.
  const lese = await request.get(url(`/o/${WIKI_E2E_TOKEN}?q=${encodeURIComponent("Zweite Fassung")}`));
  expect(await lese.text()).toContain(titel);

  const weg = await request.delete(api(`/seiten/${n.id}`), { headers: mit(WIKI_E2E_SCHLUESSEL.schreiben) });
  expect(weg.status()).toBe(200);
  expect((await request.get(api(`/seiten/${n.id}`), { headers: mit(WIKI_E2E_SCHLUESSEL.schreiben) })).status()).toBe(404);
});

test("Datei per multipart: angenommen als Bild, über den Freigabelink abrufbar; SVG abgelehnt", async ({ request }) => {
  await request.get(api("/bereiche"));
  // 1×1 PNG.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", "base64");
  const hoch = await request.post(api(`/seiten/${WIKI_E2E_SEITEN.unter.id}/dateien`), {
    headers: mit(WIKI_E2E_SCHLUESSEL.schreiben), multipart: { datei: { name: "punkt.png", mimeType: "image/png", buffer: png } },
  });
  expect(hoch.status()).toBe(201);
  const d = await hoch.json();
  expect(d).toMatchObject({ art: "bild", mime: "image/png" });
  const bild = await request.get(url(`/o/${WIKI_E2E_TOKEN}/dateien/${d.id}`));
  expect(bild.status()).toBe(200);
  expect(bild.headers()["content-type"]).toBe("image/png");
  expect(bild.headers()["x-content-type-options"]).toBe("nosniff");

  const svg = await request.post(api(`/seiten/${WIKI_E2E_SEITEN.unter.id}/dateien`), {
    headers: mit(WIKI_E2E_SCHLUESSEL.schreiben), multipart: { datei: { name: "x.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>") } },
  });
  expect(svg.status()).toBe(415);
});

test("Schnittstellen: Werkzeuge und Endpunkte, Schlüssel anlegen, einmal sehen, benutzen, widerrufen", async ({ page }) => {
  const name = `Monitor e2e ${Date.now() % 100_000}`;
  await devLogin(page, { host: WIKI_HOST, groups: "wiki-admin", callbackPath: "/schnittstellen" });
  await page.goto(url("/schnittstellen"));
  await warteAufGestreamteInhalte(page);
  await expect(page.getByRole("heading", { level: 1, name: "Schnittstellen" })).toBeVisible();
  await expect(page.getByTestId("wiki-mcp-werkzeuge")).toContainText("wiki_seite_aendern");
  await expect(page.getByTestId("wiki-api-endpunkte")).toContainText("/seiten/{id}/dateien");

  await klickeWennRuhig(page.getByRole("button", { name: "Schlüssel anlegen" }));
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("z. B. Lagemonitor").fill(name);
  await dialog.getByRole("combobox").click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: WIKI_E2E_BEREICH.name }).click();
  // Das Auswahlfeld schließen, ohne den Dialog zu schließen (Escape träfe beide).
  await dialog.getByText("Schlüssel anlegen", { exact: true }).click();
  const angelegt = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/schnittstellen"));
  await klickeWennRuhig(dialog.getByRole("button", { name: "Anlegen" }));
  await angelegt;
  const klartext = (await page.getByTestId("wiki-neuer-schluessel").textContent())?.trim() ?? "";
  expect(klartext).toMatch(/^wk_[A-Za-z0-9_-]{43}$/);
  await klickeWennRuhig(page.getByRole("dialog").getByRole("button", { name: "Fertig" }));
  await expect(page.getByTestId("wiki-neuer-schluessel")).toHaveCount(0);

  expect((await page.request.get(api("/bereiche"), { headers: mit(klartext) })).status()).toBe(200);
  await page.reload();
  await warteAufGestreamteInhalte(page);
  // Über die Tabellen-Rolle (Vorbild `einsatzbuch-anbindung.spec.ts`): `Kartentabelle` rendert Karten UND Tabelle,
  // CSS blendet eine aus, und ein reiner Textgreifer träfe zuerst die ausgeblendete Karte.
  const zeile = page.getByRole("table", { name: "API-Schlüssel" }).locator("[data-row-key]", { hasText: name });
  await expect(zeile).toBeVisible();

  await klickeWennRuhig(zeile.getByRole("button", { name: `Schlüssel widerrufen: ${name}` }));
  const widerrufen = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/schnittstellen"));
  await klickeWennRuhig(page.locator(".ant-popover:visible").getByRole("button", { name: "Widerrufen" }));
  await widerrufen;
  await expect(page.getByText(name)).toHaveCount(0);
  expect((await page.request.get(api("/bereiche"), { headers: mit(klartext) })).status()).toBe(401);
});

for (const breite of [320, 390]) {
  test(`Schnittstellen ohne seitliches Scrollen bei ${breite} px`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 800 });
    await devLogin(page, { host: WIKI_HOST, groups: "wiki-admin", callbackPath: "/schnittstellen" });
    await page.goto(url("/schnittstellen"));
    await warteAufGestreamteInhalte(page);
    await expect(page.getByRole("heading", { level: 1, name: "Schnittstellen" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}
