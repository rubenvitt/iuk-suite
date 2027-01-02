import { expect, test, type Page } from "@playwright/test";
import { devLogin, E2E_PORT, klickeWennRuhig, warteAufGestreamteInhalte } from "./fixtures";
import { E2E_FAHRZEUG_ANDERES_NAME, LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";

/**
 * Geräte aus dem Lagerbuch in der Gerätewartung (IDA-477, IDA-559): das Spineboard aus `e2e/seed-lagerbuch.ts` wird
 * am Telefon bei 320 und 390 px ohne Querscrollen bestätigt und steht danach mit dem Fahrzeug des Lagerbuchs in der
 * Liste. Danach je Bestand (Gerät, BZ-Gerät, Flasche) der ganze Weg: im Lagerbuch angelegt, in der Wartung bestätigt, im Lagerbuch bestätigt.
 */
const HOST = "wartung.localtest.me";
const url = (p: string) => `http://${HOST}:${E2E_PORT}${p}`;
const SPINEBOARD = "E2E Spineboard";

async function ohneUeberlauf(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test("Spineboard bestätigen; Lagerbuch führt Name und Ort", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 320, height: 720 });
  await devLogin(page, { host: HOST, email: "admin@localtest.me", groups: "wartung-admin", callbackPath: "/geraete" });
  await page.goto(url("/geraete"));
  await warteAufGestreamteInhalte(page);
  await ohneUeberlauf(page);

  // Bei einer Wiederholung ist es schon bestätigt.
  const knopf = page.getByRole("button", { name: "Bestätigen", exact: true });
  if (await knopf.isVisible()) {
    await klickeWennRuhig(knopf);
    const dialog = page.getByRole("dialog", { name: "Aus dem Lagerbuch bestätigen" });
    await expect(dialog).toBeVisible();
    await ohneUeberlauf(page);
    await dialog.getByRole("radio", { name: "Technik", exact: true }).click();
    await dialog.getByRole("radio", { name: "Heizungen", exact: true }).click();
    await dialog.getByRole("checkbox", { name: new RegExp(SPINEBOARD) }).check();
    await klickeWennRuhig(dialog.getByRole("button", { name: "Bestätigen" }));
    await page.waitForURL(/\/geraete\/[0-9a-f-]{36}$/);
    await page.goto(url("/geraete"));
    await warteAufGestreamteInhalte(page);
  }

  const zeile = page.getByRole("link", { name: new RegExp(SPINEBOARD) }).first();
  await expect(zeile).toBeVisible();
  await expect(page.getByText(E2E_FAHRZEUG_ANDERES_NAME).first()).toBeVisible();

  await page.setViewportSize({ width: 390, height: 720 });
  await ohneUeberlauf(page);

  await klickeWennRuhig(zeile);
  await page.waitForURL(/\/geraete\/[0-9a-f-]{36}$/);
  await warteAufGestreamteInhalte(page);
  await expect(page.getByText("Lagerbuch", { exact: true }).first()).toBeVisible();
  await ohneUeberlauf(page);
});

const BESTAENDE = [
  {
    was: "Gerät", pfad: "/verwaltung/geraete", neu: "Neues Gerät", dialog: "Neues Gerät", name: "Bezeichnung", anlegen: "Gerät anlegen",
    plan: "Heizungen", vorbelegt: false, hiorg: true,
  },
  {
    was: "BZ-Gerät", pfad: "/verwaltung/bz", neu: "Neues BZ-Gerät", dialog: "Neues BZ-Gerät", name: "Name des BZ-Geräts", anlegen: "Anlegen",
    plan: "BZ-Geräte", vorbelegt: true, hiorg: true,
  },
  {
    was: "Sauerstoffflasche", pfad: "/verwaltung/sauerstoff", neu: "Neue Flasche", dialog: "Neue Sauerstoffflasche", name: "Name der Sauerstoffflasche",
    anlegen: "Anlegen", plan: "Sauerstoffflaschen", vorbelegt: true, hiorg: false,
  },
] as const;

for (const b of BESTAENDE) {
  test(`${b.was}: im Lagerbuch angelegt, in der Wartung bestätigt, im Lagerbuch verknüpft`, async ({ page }) => {
    test.setTimeout(240_000);
    const name = `E2E ${b.was} ${Date.now()}`;
    const hiorgId = `123K${Date.now() % 100_000}`;
    const zeile = page.locator("[data-zeile]", { hasText: name });

    // Eine Sitzung gilt für beide Module.
    await devLogin(page, { host: LAGERBUCH_HOST, email: "admin@localtest.me", groups: `${LAGERBUCH_ADMIN_GRUPPE},wartung-admin`, callbackPath: b.pfad });
    await page.goto(lagerbuchUrl(b.pfad));
    await warteAufGestreamteInhalte(page);
    await klickeWennRuhig(page.getByRole("button", { name: b.neu }));
    const neu = page.getByRole("dialog", { name: b.dialog });
    if (b.was === "Gerät") await neu.getByRole("group", { name: "Klasse" }).getByRole("button", { name: "Objekt" }).click();
    await neu.getByLabel(b.name).fill(name);
    await neu.getByRole("group", { name: "Standort" }).getByRole("button", { name: /lager/i }).first().click();
    if (b.was === "BZ-Gerät") {
      await neu.getByLabel("Level-1-Bezeichnung").fill("Niedrig");
      await neu.getByLabel("Level-2-Bezeichnung").fill("Hoch");
    }
    if (b.was === "Sauerstoffflasche") await neu.getByLabel("Nennfülldruck in bar").fill("200");
    await klickeWennRuhig(neu.getByRole("button", { name: b.anlegen }));
    await expect(zeile).toContainText("Wartung muss noch bestätigen");

    await page.goto(url("/"));
    await warteAufGestreamteInhalte(page);
    await klickeWennRuhig(page.getByRole("button", { name: "Bestätigen", exact: true }));
    const dialog = page.getByRole("dialog", { name: "Aus dem Lagerbuch bestätigen" });
    await dialog.getByRole("checkbox", { name: new RegExp(name) }).check();
    const plan = dialog.getByRole("radio", { name: b.plan, exact: true });
    if (b.vorbelegt) {
      await expect(dialog.getByRole("radio", { name: "Sanität", exact: true })).toBeChecked();
      await expect(plan).toBeChecked();
    } else {
      await dialog.getByRole("radio", { name: "Technik", exact: true }).click();
      await plan.click();
    }
    await dialog.getByLabel("Seriennummer").fill("S-4711");
    if (b.hiorg) await dialog.getByLabel("HiOrg-ID").fill(hiorgId);
    else await expect(dialog.getByLabel("HiOrg-ID")).toHaveCount(0);
    await klickeWennRuhig(dialog.getByRole("button", { name: "Bestätigen" }));
    await page.waitForURL(/\/geraete\/[0-9a-f-]{36}$/);
    const akte = page.url();
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await expect(page.getByText("S-4711")).toBeVisible();
    if (b.hiorg) await expect(page.getByText(hiorgId)).toBeVisible();

    await page.goto(lagerbuchUrl(b.pfad));
    await warteAufGestreamteInhalte(page);
    await expect(zeile).toBeVisible();
    if (b.hiorg) await expect(zeile).toContainText(`HiOrg-ID ${hiorgId}`);
    await expect(zeile).not.toContainText("Wartung muss noch bestätigen");
    await klickeWennRuhig(zeile.getByRole("link", { name: new RegExp(name) }).first());
    await expect(page.getByRole("link", { name: "Zur Wartungsakte" })).toHaveAttribute("href", akte);
  });
}
