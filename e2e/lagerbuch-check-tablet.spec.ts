import { test, expect, type Page } from "@playwright/test";
import { messeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import {
  E2E_FAHRZEUG_ANDERES_NAME,
  E2E_TOKEN_CHECK,
  lagerbuchUrl,
  vollcheckWaehlen,
} from "./helpers/lagerbuch";

/**
 * IDA-446 — DER CHECK AUF DEM TABLET, UND DER KOPF AUCH AM TELEFON.
 *
 * Was jsdom nicht sehen kann und `_lib/bauform.test.ts` nur als Regel besitzt: wie es im Browser
 * AUSSIEHT. Gemessen an vier Formen, weil die Mitte (Tablet hochkant) an keinem der Enden sichtbar
 * ist (docs/design/README.md, „Tests für Responsives"):
 *
 *  - Telefon 390×844: Kopf zwei Zeilen (vorher 94 px), keine Fachleiste, Zählstand unten.
 *  - Tablet hochkant 834×1112: Fachleiste links, Zählzeile einzeilig, Zählstand als Leiste unten.
 *  - Tablet quer 1180×820 und Laptop 1280×720: Zählstand OBEN in der Fachleiste, ohne Scrollen sichtbar.
 *
 * Gegen das Fahrzeug, das schon der Zählstand-Test in `lagerbuch-helfer.spec.ts` nimmt; es wird
 * nur geöffnet, nichts gezählt und nichts abgeschlossen — die Datenbank bleibt, wie sie war.
 */

type Kasten = { x: number; y: number; width: number; height: number };
const kasten = async (page: Page, selektor: string): Promise<Kasten> => {
  const k = await page.locator(selektor).first().boundingBox();
  expect(k, `${selektor} hat keinen Kasten (unsichtbar?)`).not.toBeNull();
  return k!;
};

async function zaehlschrittOeffnen(page: Page) {
  await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_CHECK}`));
  await page.goto(lagerbuchUrl("/helfer/check"));
  await page.getByRole("link", { name: new RegExp(`^${E2E_FAHRZEUG_ANDERES_NAME}`) }).click();
  await page.waitForURL(/\/helfer\/check\?fz=/);
  await vollcheckWaehlen(page);
  await expect(page.locator("[data-rolle='zaehlliste']")).toBeVisible();
  await warteAufGestreamteInhalte(page);
}

/** Kein waagerechter Überlauf — weder im Dokument noch im Scrollkasten. */
const ueberlauf = (page: Page) => page.evaluate(() =>
  [document.documentElement, document.querySelector("main")!]
    .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.tagName));

/**
 * Die erste Zählzeile ist EINZEILIG, wenn der Stepper neben dem Namen steht statt darunter:
 * seine Oberkante liegt über der Unterkante des Namens.
 */
const zaehlzeileEinzeilig = async (page: Page) => {
  const zeile = page.locator("[data-rolle='zaehlzeile']").first();
  const name = await zeile.locator("[class*='zeileName']").boundingBox();
  const stepper = await zeile.getByRole("button", { name: /verringern$/ }).boundingBox();
  return stepper!.y < name!.y + name!.height;
};

test.describe("IDA-446 — Telefon 390×844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Kopf in zwei schmalen Zeilen, keine Fachleiste, Zählstand unten", async ({ page }, info) => {
    await zaehlschrittOeffnen(page);
    const kopf = await kasten(page, "header");
    // Vorher 94 px (Marke, Kennung, Restzeit je eine Zeile). Jetzt trägt der 56er-Ausstieg die Höhe.
    expect(kopf.height).toBeLessThanOrEqual(66);
    const marke = await kasten(page, "header [class*='marke']");
    const zeile = await kasten(page, "header [class*='kopfZeile']");
    const restzeit = await kasten(page, "header [data-rolle='restzeit']");
    expect(zeile.y).toBeGreaterThanOrEqual(marke.y + marke.height - 1);
    // Kennung und Restzeit auf einer Höhe — eine Zeile, nicht zwei.
    expect(Math.abs(restzeit.y - zeile.y)).toBeLessThan(4);

    await expect(page.locator("[data-rolle='fachleiste']")).toBeHidden();
    expect(await zaehlzeileEinzeilig(page)).toBe(false);
    // Die Leiste taucht 200 ms lang 6 px von unten auf und liegt am Telefon bündig (IDA-529).
    const stand = await messeWennRuhig(page.locator("[data-rolle='zaehl-stand']").first());
    const main = await kasten(page, "main");
    expect(stand.y + stand.height).toBeLessThanOrEqual(main.y + main.height);
    expect(stand.width).toBeGreaterThan(300);
    expect(await ueberlauf(page)).toEqual([]);
    await info.attach("telefon", { body: await page.screenshot(), contentType: "image/png" });
  });
});

test.describe("IDA-446 — Tablet hochkant 834×1112", () => {
  test.use({ viewport: { width: 834, height: 1112 }, hasTouch: true });

  test("Fachleiste links, Zählzeile einzeilig, Zählstand als Leiste unten", async ({ page }, info) => {
    await zaehlschrittOeffnen(page);
    const leiste = await kasten(page, "[data-rolle='fachleiste']");
    const liste = await kasten(page, "[data-rolle='zaehlliste']");
    expect(leiste.x + leiste.width).toBeLessThanOrEqual(liste.x);
    expect(Math.abs(leiste.y - liste.y)).toBeLessThan(2);
    expect(await zaehlzeileEinzeilig(page)).toBe(true);

    // Der Stand steht NICHT in der Leistenspalte, sondern über die volle Breite am unteren Rand.
    const stand = await kasten(page, "[data-rolle='zaehl-stand']");
    const main = await kasten(page, "main");
    expect(stand.width).toBeGreaterThan(liste.width);
    expect(stand.y + stand.height).toBeLessThanOrEqual(main.y + main.height);
    expect(stand.y).toBeGreaterThan(liste.y);
    expect(await ueberlauf(page)).toEqual([]);
    await info.attach("tablet-hoch", { body: await page.screenshot(), contentType: "image/png" });
  });
});

for (const quer of [
  { name: "Tablet quer", width: 1180, height: 820 },
  { name: "Laptop", width: 1280, height: 720 },
]) {
  test.describe(`IDA-446 — ${quer.name} ${quer.width}×${quer.height}`, () => {
    test.use({ viewport: { width: quer.width, height: quer.height } });

    test("„Weiterzählen\" steht in der Fachleiste, ohne Scrollen sichtbar, und unten ist keine Leiste", async ({ page }, info) => {
      await zaehlschrittOeffnen(page);
      const leiste = await kasten(page, "[data-rolle='fachleiste']");
      const stand = await kasten(page, "[data-rolle='zaehl-stand']");
      const liste = await kasten(page, "[data-rolle='zaehlliste']");
      // In der Spalte der Leiste, über ihr, und links von den Fächern.
      expect(Math.abs(stand.x - leiste.x)).toBeLessThan(2);
      expect(stand.width).toBeLessThanOrEqual(leiste.width + 1);
      expect(stand.y + stand.height).toBeLessThanOrEqual(leiste.y);
      expect(stand.x + stand.width).toBeLessThanOrEqual(liste.x);
      // Ohne Scrollen ganz im Bild.
      expect(stand.y + stand.height).toBeLessThanOrEqual(quer.height);
      await expect(page.getByRole("button", { name: "Weiterzählen" })).toBeInViewport({ ratio: 1 });
      expect(await zaehlzeileEinzeilig(page)).toBe(true);

      // Der Weg über die Leiste: ein Tipp klappt das Fach auf (hier ist es das einzige — es bleibt offen).
      const fach = page.locator("[data-rolle='fachleiste-fach']").first();
      await fach.click();
      await expect(fach).toHaveAttribute("aria-current", "true");
      await expect(page.locator("[data-rolle='fach-kopf']").first()).toHaveAttribute("aria-expanded", "true");

      // Beim Scrollen klebt die Leiste mit dem Stand oben im Bild.
      await page.locator("main").evaluate((m) => { m.scrollTop = m.scrollHeight; });
      await expect(page.getByRole("button", { name: "Weiterzählen" })).toBeInViewport({ ratio: 1 });
      expect(await ueberlauf(page)).toEqual([]);
      await info.attach(quer.name, { body: await page.screenshot(), contentType: "image/png" });
    });
  });
}
