import type { Locator, Page } from "@playwright/test";
import { klickeWennRuhig } from "../fixtures";

/**
 * Griffe der Lagerbuch-Verwaltung (IDA-538): Zeilen statt Tabellen, Pillen statt Auswahlfeldern,
 * Seltenes hinter „Weitere Aktionen“.
 */
export const zeilen = (ort: Page | Locator): Locator => ort.locator("[data-zeile]");
export const zeileMit = (ort: Page | Locator, text: string): Locator => zeilen(ort).filter({ hasText: text });

export const pille = (ort: Page | Locator, gruppe: string, text: string | RegExp): Locator =>
  ort.getByRole("group", { name: gruppe, exact: true }).getByRole("button", { name: text, exact: true });

export async function waehlePille(ort: Page | Locator, gruppe: string, text: string | RegExp): Promise<void> {
  await klickeWennRuhig(pille(ort, gruppe, text));
}

export async function weitereAktion(page: Page, text: string, name = "Weitere Aktionen"): Promise<void> {
  await klickeWennRuhig(page.getByRole("button", { name, exact: true }));
  await page.getByRole("menuitem", { name: text, exact: true }).click();
}

/** Die Meldung nach einer Tat, mit „Rückgängig“. */
export const meldung = (page: Page): Locator => page.locator("[data-rolle='tat-meldung']");

/** Lauscht ab sofort; erst danach klicken und dann auf die Antwort warten (Falle 10). */
export const aktionsAntwort = (page: Page) => page.waitForResponse(
  (r) => r.request().method() === "POST" && r.request().headers()["next-action"] !== undefined,
  { timeout: 60_000 },
);
