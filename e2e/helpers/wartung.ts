import { expect, type Page } from "@playwright/test";
import { E2E_PORT, klickeWennRuhig, warteAufGestreamteInhalte } from "../fixtures";

/** Gerätewartung (IDA-520): ein Gerät über den Dialog anlegen und in der Akte landen. */
export const WARTUNG = "wartung.localtest.me";
export const wartungUrl = (p: string) => `http://${WARTUNG}:${E2E_PORT}${p}`;

export interface NeuesGeraet {
  name: string;
  /** Name des Wartungsplans; ohne Angabe „Stromerzeuger“. */
  plan?: string;
  /** Statt eines Plans eine Vorlage. */
  vorlage?: string;
  /** Fehlt sie, bleibt die vorgewählte Gruppe (oder es gibt nur eine). */
  gruppe?: "Technik" | "I&K";
  ort?: string;
  /** Betriebsstunden stehen nicht im Anlegen, sondern in der Akte unter „Bearbeiten“. */
  stunden?: string;
}

/** Öffnet „Gerät anlegen“ und füllt Name, Plan und Gruppe; der Ort bleibt offen. */
export async function oeffneAnlegen(page: Page, w: NeuesGeraet) {
  await page.goto(wartungUrl("/geraete"));
  await warteAufGestreamteInhalte(page);
  await klickeWennRuhig(page.getByRole("button", { name: "Gerät anlegen" }));
  const dialog = page.getByRole("dialog", { name: "Gerät anlegen" });
  await dialog.getByLabel("Name", { exact: true }).fill(w.name);
  const [art, name] = w.vorlage ? ["Vorlage", w.vorlage] : ["Wartungsplan", w.plan ?? "Stromerzeuger"];
  await dialog.getByRole("radiogroup", { name: art }).getByRole("radio", { name, exact: true }).click();
  if (w.gruppe) await dialog.getByRole("radiogroup", { name: "Gruppe" }).getByRole("radio", { name: w.gruppe, exact: true }).click();
  return dialog;
}

export async function legeGeraetAn(page: Page, w: NeuesGeraet): Promise<string> {
  const dialog = await oeffneAnlegen(page, w);
  const orte = dialog.getByRole("radiogroup", { name: "Wo steht es?" });
  const woanders = orte.getByRole("radio", { name: "Woanders" });
  if (await woanders.count()) await woanders.click();
  await dialog.getByLabel("Ort", { exact: true }).fill(w.ort ?? "Lager E2E");
  await klickeWennRuhig(dialog.getByRole("button", { name: "Anlegen" }));
  await page.waitForURL(/\/geraete\/[0-9a-f-]{36}$/);
  await warteAufGestreamteInhalte(page);
  if (w.stunden) {
    await klickeWennRuhig(page.getByRole("button", { name: "Bearbeiten", exact: true }).first());
    const formular = page.getByRole("dialog", { name: "Gerät bearbeiten" });
    await formular.getByLabel("Betriebsstunden").fill(w.stunden);
    await klickeWennRuhig(formular.getByRole("button", { name: "Speichern" }));
    await expect(formular).toBeHidden();
  }
  return page.url().split("/").pop()!;
}

/** Am Gerät jeden Schritt antippen. */
export async function hakeAlleAb(page: Page): Promise<number> {
  const schritte = page.getByRole("checkbox");
  await expect(schritte.first()).toBeVisible();
  const anzahl = await schritte.count();
  for (let i = 0; i < anzahl; i++) await schritte.nth(i).click();
  return anzahl;
}
