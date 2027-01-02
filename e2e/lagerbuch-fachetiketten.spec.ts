import { expect, test } from "@playwright/test";
import { devLogin, warteAufGestreamteInhalte } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";
import { FACH_BREITE_MM, FACH_HOEHE_MM } from "@/app/m/lagerbuch/_lib/fachEtikettMasse";

/** IDA-555: Seitengröße und Zahl der Etiketten kennt nur ein erzeugtes PDF, die Schriftgröße nur ein echtes Layout. */
test("Fachetiketten: vom Fahrzeug zu einem Etikett je Fach, nur mit dem Namen", async ({ page }) => {
  await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
  await page.goto(lagerbuchUrl("/verwaltung/fahrzeuge/e2e-taschen-fahrzeug"));
  await warteAufGestreamteInhalte(page);
  await expect(async () => {
    await page.getByRole("button", { name: "Weitere Aktionen" }).click();
    await page.getByRole("link", { name: "Fachetiketten drucken" }).click({ timeout: 2_000 });
  }).toPass();
  await page.waitForURL((u) => u.pathname === "/verwaltung/fachetiketten");
  await page.waitForLoadState("networkidle");

  const karten = page.locator(".lb-fachkarte");
  const namen = await karten.allTextContents();
  expect(namen).toEqual(expect.arrayContaining(["Schrank links", "Rucksack – Deckelfach"]));
  await expect(page.locator(".lb-fachbogen svg")).toHaveCount(0);

  // Erstes und letztes abwählen: beides darf kein leeres Etikett auswerfen.
  await karten.first().locator("input").uncheck();
  await karten.last().locator("input").uncheck();
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  const seiten = [...pdf.matchAll(/MediaBox\s*\[\s*[\d.-]+\s+[\d.-]+\s+([\d.-]+)\s+([\d.-]+)/g)]
    .map((m) => [Math.round(Number(m[1]) / 2.83465), Math.round(Number(m[2]) / 2.83465)]);
  expect(seiten).toEqual(Array.from({ length: namen.length - 2 }, () => [FACH_BREITE_MM, FACH_HOEHE_MM]));
});

test("Fachetiketten: jeder Name passt ganz, auch auf Papier", async ({ page }) => {
  await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
  await page.goto(lagerbuchUrl("/verwaltung/fachetiketten?fz=e2e-taschen-fahrzeug"));
  await page.waitForLoadState("networkidle");
  const gross = page.locator(".lb-fachName");
  await expect.poll(() => gross.first().evaluate((e) => parseFloat((e as HTMLElement).style.fontSize))).toBeGreaterThan(15);
  await page.emulateMedia({ media: "print" });
  expect(await gross.evaluateAll((alle) => alle
    .filter((e) => e.scrollWidth > e.parentElement!.clientWidth || e.scrollHeight > e.parentElement!.clientHeight)
    .map((e) => e.textContent))).toEqual([]);

  // Kein Grau unter dem Etikett: ein Thermodrucker macht daraus Punkte.
  expect(await page.locator(".lb-fachbogen").evaluate((bogen) => {
    const farben = new Set<string>();
    for (let e: Element | null = bogen; e; e = e.parentElement) farben.add(getComputedStyle(e).backgroundColor);
    return [...farben].filter((f) => f !== "rgba(0, 0, 0, 0)" && f !== "rgb(255, 255, 255)");
  })).toEqual([]);
});

test("Fachetiketten: eine unbekannte Einheit nennt den Weg zurück", async ({ page }) => {
  await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE, callbackPath: "/verwaltung" });
  await page.goto(lagerbuchUrl("/verwaltung/fachetiketten?fz=gibtsnicht"));
  await expect(page.getByRole("link", { name: "Zurück zu Fahrzeugen und Taschen" })).toBeVisible();
});
