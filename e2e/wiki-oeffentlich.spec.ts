import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT, warteAufGestreamteInhalte } from "./fixtures";
import { WIKI_E2E_SEITEN, WIKI_E2E_TOKEN, WIKI_HOST } from "./helpers/wiki";

/**
 * Wiki, Leseansicht über den Freigabelink (WIKI-5): ohne Anmeldung, nur der eine Bereich, echte 404 für einen
 * ungültigen Link, Suche im Bereich, kein seitliches Scrollen am Telefon. Daten aus `e2e/seed-wiki.ts`.
 */
const url = (p: string) => `http://${WIKI_HOST}:${E2E_PORT}${p}`;
const START = `/o/${WIKI_E2E_TOKEN}`;

async function seitwaerts(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test("ohne Anmeldung: Bereich, Seitenliste, Inhalt, Stand — mit noindex und no-store", async ({ page }) => {
  const antwort = await page.goto(url(START));
  expect(antwort?.status()).toBe(200);
  const kopf = antwort!.headers();
  expect(kopf["x-robots-tag"]).toContain("noindex");
  expect(kopf["referrer-policy"]).toBe("no-referrer");
  expect(kopf["cache-control"]).toContain("no-store");
  await warteAufGestreamteInhalte(page);
  await expect(page.getByRole("heading", { level: 1, name: "e2e Freigabe" })).toBeVisible();
  await expect(page.getByText("Bereitstand", { exact: true })).toBeVisible();
  const liste = page.getByTestId("wiki-oeffentlich-liste");
  await expect(liste.getByRole("link", { name: WIKI_E2E_SEITEN.start.titel })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 2, name: WIKI_E2E_SEITEN.start.titel })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("TMO 1");
  await expect(page.getByText(/^Stand \d{1,2}\. \S+ \d{4}$/)).toBeVisible();
  await expect(page.getByText("Seed-Rolle")).toHaveCount(0);
  // Keine antd-Bausteine in der Leseansicht; `.ant-app` ist die suiteweite Hülle aus `app/layout.tsx` (`AntdProvider`).
  await expect(page.locator("[class*='ant-']:not(.ant-app)")).toHaveCount(0);

  await liste.getByRole("link", { name: WIKI_E2E_SEITEN.unter.titel }).click();
  await page.waitForURL(url(`${START}/${WIKI_E2E_SEITEN.unter.slug}`));
  await expect(page.getByRole("heading", { level: 2, name: WIKI_E2E_SEITEN.unter.titel })).toBeVisible();
});

test("Links im Text: Seiten des Bereichs über den Freigabelink, alles andere ohne Link; auch die Seite „Dateien“", async ({ page }) => {
  const antwort = await page.goto(url(`${START}/${WIKI_E2E_SEITEN.dateien.slug}`));
  expect(antwort?.status()).toBe(200);
  await warteAufGestreamteInhalte(page);
  const artikel = page.getByRole("article");
  await expect(artikel.getByRole("link")).toHaveCount(2);
  await expect(artikel.getByRole("link", { name: "Start" })).toHaveAttribute("href", `${START}/${WIKI_E2E_SEITEN.start.slug}`);
  await artikel.getByRole("link", { name: "Laden" }).click();
  await expect(page.getByRole("heading", { level: 2, name: WIKI_E2E_SEITEN.unter.titel })).toBeVisible();
});

test("Suche im Bereich: Treffer markiert, eine Seite eines anderen Bereichs findet sie nicht", async ({ page }) => {
  await page.goto(url(START));
  await warteAufGestreamteInhalte(page);
  const feld = page.getByRole("searchbox", { name: "In diesem Bereich suchen" });
  await feld.fill("TMO");
  await feld.press("Enter");
  await page.waitForURL((u) => u.searchParams.get("q") === "TMO");
  await expect(page.locator("article mark").first()).toHaveText("TMO");
  await expect(page.getByTestId("wiki-oeffentlich-liste").getByRole("link", { name: WIKI_E2E_SEITEN.start.titel })).toBeVisible();

  await page.goto(url(`${START}?q=${encodeURIComponent("Steht nicht im Link")}`));
  await expect(page.getByText("Nichts gefunden")).toBeVisible();
});

test("ungültiger Link und fremde Seite: echte 404 mit demselben neutralen Satz", async ({ page }) => {
  for (const pfad of [`/o/${"x".repeat(24)}`, `/o/kurz`, `/o/${"x".repeat(24)}/${WIKI_E2E_SEITEN.start.slug}`, `${START}/${WIKI_E2E_SEITEN.intern.slug}`]) {
    const antwort = await page.goto(url(pfad));
    expect(antwort?.status(), pfad).toBe(404);
    await expect(page.getByText("Dieser Link ist nicht mehr gültig.")).toBeVisible();
    await expect(page.getByText("e2e Freigabe")).toHaveCount(0);
    await expect(page.getByRole("link")).toHaveCount(0);
  }
  const datei = await page.request.get(url(`${START}/dateien/00000000-0000-4000-8000-000000000000`));
  expect(datei.status()).toBe(404);
});

for (const breite of [320, 390]) {
  test(`kein seitliches Scrollen bei ${breite} px, Seitenliste waagerecht`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 760 });
    await page.goto(url(START));
    await warteAufGestreamteInhalte(page);
    expect(await seitwaerts(page)).toBeLessThanOrEqual(0);
    const [a, b] = await page.getByTestId("wiki-oeffentlich-liste").getByRole("link").all();
    const [ka, kb] = [await a.boundingBox(), await b.boundingBox()];
    expect(Math.abs(ka!.y - kb!.y)).toBeLessThan(4);
    for (const link of [a, b]) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
}
