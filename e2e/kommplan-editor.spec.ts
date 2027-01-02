import { mkdirSync } from "node:fs";
import { expect, test, type Locator, type Page, type Response } from "@playwright/test";
import { devLogin, klickeWennRuhig, warteAufGestreamteInhalte, warteAufSpaltenaufteilung } from "./fixtures";
import { ADMIN, HOST, ersteStelle, flyinTitel, istAktion, istSpeichern, karten, neuerPlan, oeffneEditor, rumpf, speichertNach, url } from "./kommplan-hilfen";

/**
 * Kommunikationspläne, Phase 2: der Diagramm-Editor (Spec §6.1–6.4, §6.6). Jeder bearbeitende Test
 * legt seinen eigenen Plan an — die Seed-Pläne gehören `e2e/kommplan.spec.ts`. Jeder ausgelöste
 * Aufruf einer Server Action wird per `waitForResponse` geprüft (Falle 10): Speichern trägt
 * `"version"` im Rumpf, die Standabfrage beim Montieren des Editors (Entscheidung 21) trägt weder
 * `"version"` noch `"titel"`, die Zeichen-Nachladung trägt Zeichenschlüssel.
 */
const EINSATZ = "beispiel-einsatz-2026-02-22";

test("Zugangsgruppe: „Neu“ für eigene Pläne, ein geteilter Plan ohne Einladung bleibt Betrachter ohne Griffe", async ({ page }) => {
  await devLogin(page, { host: HOST, groups: "kommplan-nutzer", callbackPath: "/" });
  await page.goto(url("/"));
  await warteAufSpaltenaufteilung(page);
  await expect(page.getByRole("heading", { level: 1, name: "Kommunikationspläne" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Neu", exact: true })).toBeVisible();
  await page.goto(url(`/p/${EINSATZ}`));
  await warteAufSpaltenaufteilung(page);
  await expect(page.getByRole("button", { name: "Rückgängig" })).toHaveCount(0);
  await klickeWennRuhig(page.locator('.kp-betrachter [data-karte="el"]'));
  await expect(page.locator("[data-griff]")).toHaveCount(0);
});

test("anlegen → erste Stelle → Unter- und Seitenstelle per Griff → gespeichert → nach Neuladen noch da", async ({ page }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  await neuerPlan(page, "e2e Anlegen");
  await expect(page.getByRole("heading", { level: 1, name: "e2e Anlegen" })).toBeVisible();
  await ersteStelle(page, "Einsatzleitung");

  await klickeWennRuhig(page.locator('[data-griff="unter"]'));
  await expect(karten(page)).toHaveCount(2);
  await expect(flyinTitel(page)).toBeFocused();
  await expect(flyinTitel(page)).toHaveValue("");
  await speichertNach(page, () => flyinTitel(page).fill("EA Nord"));

  await klickeWennRuhig(karten(page).filter({ hasText: "Einsatzleitung" }));
  await klickeWennRuhig(page.getByRole("button", { name: "Seitenstelle links von Einsatzleitung anlegen" }));
  await expect(karten(page)).toHaveCount(3);
  await speichertNach(page, () => flyinTitel(page).fill("KatSL"));
  await expect(page.getByRole("group", { name: "Auswahl: KatSL" })).toBeVisible();
  await expect(page.locator('[data-griff="unter"], [data-griff="links"], [data-griff="rechts"]')).toHaveCount(0);

  await oeffneEditor(page, () => page.reload());
  await expect(karten(page)).toHaveCount(3);
  await expect(page.locator(".kp-betrachter")).toContainText("EA Nord");
  await expect(page.locator(".kp-speicherstatus")).toHaveText("Gespeichert");
});

test("Tastatur ohne Maus: Enter → N → Titel → Esc, Pfeile, Entf, Strg/Cmd+Z (Entscheidung 17)", async ({ page }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  await neuerPlan(page, "e2e Tastatur");
  await ersteStelle(page, "EL");
  const flaeche = page.locator(".kp-betrachter");
  await page.keyboard.press("Enter"); // „fertig“ im Titelfeld
  await expect(flyinTitel(page)).toHaveCount(0);
  await expect(flaeche).toBeFocused();
  await page.keyboard.press("n");
  await expect(karten(page)).toHaveCount(2);
  await expect(flyinTitel(page)).toBeFocused();
  await speichertNach(page, () => flyinTitel(page).fill("EA 1"));
  await page.keyboard.press("Escape");
  await expect(flaeche).toBeFocused(); // kein flaeche.focus() von Hand: das Schließen gibt ihn zurück
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("group", { name: "Auswahl: EL" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("group", { name: "Auswahl: EA 1" })).toBeVisible();
  await speichertNach(page, () => page.keyboard.press("Delete"));
  await expect(karten(page)).toHaveCount(1);
  await expect(page.locator(".kp-betrachter [data-meldung]")).toContainText("„EA 1“ gelöscht.");
  await expect(flaeche).toBeFocused();
  await speichertNach(page, () => page.keyboard.press("ControlOrMeta+z"));
  await expect(karten(page)).toHaveCount(2);
  await speichertNach(page, () => page.keyboard.press("ControlOrMeta+Shift+z"));
  await expect(karten(page)).toHaveCount(1);
});

test("Schleife N → Titel → Enter → N in Tippgeschwindigkeit: keine Eingabe geht verloren (Review Phase 2)", async ({ page }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  await neuerPlan(page, "e2e Schleife");
  await ersteStelle(page, "EL");
  // Bewusst OHNE toBeFocused zwischen den Schritten: N kam früher während der Schließanimation, der
  // Fokus landete erst rund 530 ms später im Titel, und was dazwischen getippt wurde, war weg.
  for (const name of ["Nord", "Sued", "West", "Ost"]) {
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
    await page.keyboard.press("n");
    await page.keyboard.type(name, { delay: 80 });
  }
  await speichertNach(page, () => page.keyboard.press("Enter"));
  await expect(karten(page)).toHaveCount(5);
  const titel = await karten(page).evaluateAll((ks) => ks.map((k) => k.textContent ?? ""));
  for (const name of ["EL", "Nord", "Sued", "West", "Ost"]) expect(titel.some((t) => t.startsWith(name)), `${name} in ${JSON.stringify(titel)}`).toBe(true);
});

test("freie Stelle: steht ohne Linie neben dem Hauptbaum, trägt eigene Unterstellen, kein Überlauf am Telefon (IDA-353)", async ({ page }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  const id = await neuerPlan(page, "e2e Freie Stelle");
  await oeffneEditor(page, () => page.goto(url(`/p/${id}?ansicht=diagramm`)));
  await ersteStelle(page, "Einsatzleitung");
  await page.keyboard.press("Escape");

  await klickeWennRuhig(page.getByRole("button", { name: "+ Freie Stelle" }));
  await expect(karten(page)).toHaveCount(2);
  await expect(flyinTitel(page)).toBeFocused();
  await speichertNach(page, () => flyinTitel(page).fill("Polizei"));
  await page.keyboard.press("Escape");
  await expect(page.getByRole("group", { name: "Auswahl: Polizei" })).toBeVisible();
  await klickeWennRuhig(page.locator('[data-griff="unter"]'));
  await speichertNach(page, () => flyinTitel(page).fill("Streife"));
  await page.keyboard.press("Escape");

  await oeffneEditor(page, () => page.reload());
  await expect(karten(page)).toHaveCount(3);
  // Zwei Bäume: Linien nur im Netz der freien Stelle, keine von der Einsatzleitung aus.
  const ids = await karten(page).evaluateAll((k) => k.map((x) => [x.getAttribute("data-karte"), x.textContent ?? ""] as const));
  const el = ids.find(([, t]) => t.includes("Einsatzleitung"))![0]!;
  const frei = ids.find(([, t]) => t.includes("Polizei"))![0]!;
  await expect(page.locator(`.kp-betrachter [data-netz^="${el}>"]`)).toHaveCount(0);
  await expect(page.locator(`.kp-betrachter [data-netz^="${frei}>"]`).first()).toBeAttached();

  for (const breite of [390, 320]) {
    await page.setViewportSize({ width: breite, height: 800 });
    await oeffneEditor(page, () => page.goto(url(`/p/${id}`)));
    await expect(page.locator(".kp-gliederung").getByRole("button", { name: "+ Freie Stelle" })).toBeVisible();
    const ueber = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(ueber, `${breite} px`).toBeLessThanOrEqual(0);
  }
});

test("Verweis auf einen anderen Plan: im Flyin wählen, Karte zeigt den Titel, Klick öffnet den Plan (IDA-355)", async ({ page }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  const id = await neuerPlan(page, "e2e Planverweis");
  await oeffneEditor(page, () => page.goto(url(`/p/${id}?ansicht=diagramm`)));
  await ersteStelle(page, "Abschnitt Nord");
  const wahl = page.locator(".kp-flyin [data-planverweis-wahl]").getByLabel("Plan", { exact: true });
  await wahl.scrollIntoViewIfNeeded();
  await klickeWennRuhig(wahl);
  await wahl.fill("22.02.2026");
  await speichertNach(page, () => klickeWennRuhig(page.locator(".ant-select-item-option", { hasText: "Einsatz 22.02.2026" })));
  await page.keyboard.press("Escape");
  await expect(page.locator(".kp-betrachter [data-karte]")).toContainText("→ Kommunikationsplan Einsatz");

  for (const breite of [390, 320]) {
    await page.setViewportSize({ width: breite, height: 800 });
    const ueber = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(ueber, `${breite} px`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await oeffneEditor(page, () => page.reload());
  await klickeWennRuhig(page.getByRole("button", { name: "Einpassen" }));
  await page.locator(".kp-betrachter [data-planverweis]").click();
  await page.waitForURL(/\/p\/beispiel-einsatz-2026-02-22$/);
});

test("Hinweise in der Fläche liegen im Bild — Desktop, Tablet, Telefon, auch bei offenem Flyin (Review Phase 2)", async ({ page, context }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  const id = await neuerPlan(page, "e2e Hinweise");
  // Ausdrücklich das Diagramm: ohne Parameter zeigt 390 px die Gliederung (Phase 3). Nicht den Umschalter
  // klicken — im Automodus ist „Diagramm" ab 768 px schon gewählt, ein Klick löste kein onChange aus.
  await oeffneEditor(page, () => page.goto(url(`/p/${id}?ansicht=diagramm`)));
  await expect(page.locator(".kp-editor")).toHaveAttribute("data-editoransicht", "diagramm");
  await ersteStelle(page, "EL");
  await page.keyboard.press("Enter");
  await page.keyboard.press("n");
  await speichertNach(page, () => flyinTitel(page).fill("EA 1"));
  await page.keyboard.press("Escape");
  const hinweis = page.locator(".kp-betrachter [data-meldung]");
  /** Per Tastatur, von EL oder EA 1 aus: ein Klick auf die schon gewählte Karte öffnete das Flyin. */
  const waehleEa1 = async () => {
    await page.locator(".kp-betrachter").focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("group", { name: "Auswahl: EA 1" })).toBeVisible();
  };
  for (const [breite, hoehe] of [[1440, 900], [1024, 768], [390, 844]] as const) {
    await page.setViewportSize({ width: breite, height: hoehe });
    await page.evaluate(() => window.scrollTo(0, 0));
    await waehleEa1();
    await speichertNach(page, () => page.keyboard.press("Delete"));
    await expect(hinweis).toContainText("„EA 1“ gelöscht.");
    await expect(hinweis, `${breite}×${hoehe}`).toBeInViewport({ ratio: 1 });
    await speichertNach(page, () => klickeWennRuhig(hinweis.getByRole("button", { name: "Rückgängig" })));
    await expect(karten(page)).toHaveCount(2);
  }
  // Speicherfehler bei offenem Flyin: der Hinweis mit „Erneut versuchen“ steht im Bild, nicht unter dem Rand
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await waehleEa1();
  await page.keyboard.press("Enter");
  await expect(flyinTitel(page)).toBeFocused();
  await context.setOffline(true);
  await flyinTitel(page).fill("EA 1 offline");
  await expect(page.locator(".kp-speicherstatus")).toHaveText("Nicht gespeichert");
  await expect(hinweis).toContainText("Nicht gespeichert");
  await expect(hinweis).toBeInViewport({ ratio: 1 });
  const wieder = page.waitForResponse(istSpeichern);
  await context.setOffline(false); // „online“ sendet sofort erneut
  expect((await wieder).status()).toBe(200);
  await expect(page.locator(".kp-speicherstatus")).toHaveText(/^Gespeichert \d\d:\d\d$/);
});

test("Flyin: Zeichen suchen, Verbindung eintippen, Einheiten als Liste — alles steht im Diagramm", async ({ page }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  await neuerPlan(page, "e2e Flyin");
  await ersteStelle(page, "EL");
  await klickeWennRuhig(page.locator('[data-griff="unter"]'));
  await speichertNach(page, () => flyinTitel(page).fill("EA 1"));
  const flyin = page.locator(".kp-flyin");

  // Falle 10: die Suche lädt Symbole nach (eigener POST), die Wahl speichert (noch einer) — beide einzeln prüfen
  const symbole = page.waitForResponse((r) => istAktion(r) && rumpf(r).includes("rezept:D.1.4") && !rumpf(r).includes('"version"'));
  await flyin.getByLabel("Zeichen suchen").fill("d.1.4");
  expect((await symbole).status()).toBe(200);
  await speichertNach(page, () => klickeWennRuhig(flyin.locator('[data-zeichen="rezept:D.1.4"]')));
  await expect(karten(page).filter({ hasText: "EA 1" }).locator('use[href="#kp-rezept-D-1-4"]')).toHaveCount(1);

  await klickeWennRuhig(flyin.getByRole("button", { name: "Neue Verbindung" }));
  await expect(flyin.getByLabel("Bezeichnung der neuen Verbindung")).toBeFocused();
  await flyin.getByLabel("Bezeichnung der neuen Verbindung").fill("R_UE_2");
  await speichertNach(page, () => page.keyboard.press("Enter"));
  await expect(page.locator(".kp-betrachter [data-sechseck]")).toHaveCount(1);

  await klickeWennRuhig(flyin.getByRole("button", { name: "Liste einfügen" }));
  await expect(flyin.getByLabel("Einheiten, je Zeile eine")).toBeFocused();
  await flyin.getByLabel("Einheiten, je Zeile eine").fill("RTW RK UE 40-83-5\nKTW RK UE 40-92-1");
  await speichertNach(page, () => page.keyboard.press("ControlOrMeta+Enter"));
  await expect(page.locator(".kp-betrachter [data-einheit]")).toHaveCount(2);
  await expect(page.getByRole("list", { name: "Legende" })).toContainText("Digitalfunk TMO");
});

test("Weitere Verbindung quer durch den Plan: gestrichelt im Diagramm und im Druck, wieder entfernbar (IDA-556)", async ({ page }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  const id = await neuerPlan(page, "e2e Querverbindung");
  await ersteStelle(page, "Leitstelle");
  for (const titel of ["EAL", "Trupp"]) {
    await klickeWennRuhig(page.locator('[data-griff="unter"]'));
    await speichertNach(page, () => flyinTitel(page).fill(titel));
  }
  const flyin = page.locator(".kp-flyin");
  await flyin.getByLabel("Verbinden mit").click();
  await page.getByTitle("Leitstelle", { exact: true }).click();
  await klickeWennRuhig(flyin.getByRole("button", { name: "Verbindung neu anlegen" }));
  await flyin.getByLabel("Bezeichnung der neuen Verbindung").fill("K_UE_2");
  await speichertNach(page, () => page.keyboard.press("Enter"));
  await expect(page.locator(".kp-betrachter [data-quer-ende]")).toHaveCount(1);
  await expect(flyin.getByText("Leitstelle über K_UE_2 · Digitalfunk TMO")).toBeVisible();
  await page.goto(url(`/p/${id}/druck/a4`));
  await warteAufGestreamteInhalte(page);
  await expect(page.locator("svg.kp-blatt [data-quer-ende]")).toHaveCount(1);

  await oeffneEditor(page, () => page.goto(url(`/p/${id}`)));
  await karten(page).filter({ hasText: "Trupp" }).click();
  await page.keyboard.press("Enter");
  await speichertNach(page, () => klickeWennRuhig(flyin.getByRole("button", { name: "Verbindung zu Leitstelle über K_UE_2 · Digitalfunk TMO entfernen" })));
  await expect(page.locator(".kp-betrachter [data-quer-ende]")).toHaveCount(0);
});

test("Konflikt zwischen zwei Fenstern: Hinweis, „Neu laden“ zeigt die andere Fassung", async ({ page, context }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  const id = await neuerPlan(page, "e2e Konflikt");
  await ersteStelle(page, "Fassung A");
  const zweite = await context.newPage();
  await oeffneEditor(zweite, () => zweite.goto(url(`/p/${id}`)));
  await speichertNach(page, () => flyinTitel(page).fill("Fassung A2"));

  await klickeWennRuhig(karten(zweite).first());
  await klickeWennRuhig(zweite.locator('[data-griff="bearbeiten"]'));
  const antwort = zweite.waitForResponse(istSpeichern);
  await flyinTitel(zweite).fill("Fassung B");
  expect((await antwort).status()).toBe(200);
  await expect(zweite.getByText("Jemand anderes hat diesen Plan inzwischen geändert.")).toBeVisible();
  await expect(zweite.locator(".kp-speicherstatus")).toHaveText("Konflikt");
  await klickeWennRuhig(zweite.getByRole("button", { name: "Neu laden" }));
  await expect(zweite.locator(".kp-betrachter")).toContainText("Fassung A2");
  await expect(zweite.getByText("Jemand anderes hat diesen Plan inzwischen geändert.")).toHaveCount(0);
  await zweite.close();
});

test("Offener Konflikt: das Menü und „Alle Pläne“ fragen vor dem Verlassen (IDA-357)", async ({ page, context }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  const id = await neuerPlan(page, "e2e Konflikt verlassen");
  await ersteStelle(page, "Fassung A");
  const zweite = await context.newPage();
  await oeffneEditor(zweite, () => zweite.goto(url(`/p/${id}`)));
  await speichertNach(page, () => flyinTitel(page).fill("Fassung A2"));

  await klickeWennRuhig(karten(zweite).first());
  await klickeWennRuhig(zweite.locator('[data-griff="bearbeiten"]'));
  const antwort = zweite.waitForResponse(istSpeichern);
  await flyinTitel(zweite).fill("Fassung B");
  expect((await antwort).status()).toBe(200);
  await expect(zweite.locator(".kp-speicherstatus")).toHaveText("Konflikt");
  await zweite.keyboard.press("Escape");
  await expect(zweite.locator(".kp-flyin")).toBeHidden();

  const dialog = zweite.getByRole("dialog").filter({ hasText: "Speicherkonflikt offen" });
  await klickeWennRuhig(zweite.getByTestId("modulleiste").getByRole("link", { name: "Archiv" }));
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Bleiben" })).toBeFocused();
  await dialog.getByRole("button", { name: "Bleiben" }).click();
  await expect(dialog).toBeHidden();
  expect(new URL(zweite.url()).pathname).toBe(`/p/${id}`);
  await expect(zweite.getByText("Jemand anderes hat diesen Plan inzwischen geändert.")).toBeVisible();

  await klickeWennRuhig(zweite.getByTestId("seitenkopf-zurueck"));
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Trotzdem verlassen" }).click();
  await zweite.waitForURL(url("/"));
  await expect(zweite.getByRole("heading", { level: 1, name: "Kommunikationspläne" })).toBeVisible();
  await zweite.close();
});

test("Browser-Zurück: der Editor zeigt den gespeicherten Stand, die nächste Änderung speichert ohne Konflikt (Entscheidung 21)", async ({ page }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  await neuerPlan(page, "e2e Zurück");
  await ersteStelle(page, "Vorher");
  await speichertNach(page, () => flyinTitel(page).fill("Nachher"));
  await page.keyboard.press("Escape");
  await klickeWennRuhig(page.getByRole("link", { name: /Alle Pläne/ }));
  await page.waitForURL(url("/"));
  await oeffneEditor(page, () => page.goBack());
  await expect(page.locator(".kp-betrachter")).toContainText("Nachher");
  await klickeWennRuhig(karten(page).first());
  await klickeWennRuhig(page.locator('[data-griff="bearbeiten"]'));
  await speichertNach(page, () => flyinTitel(page).fill("Danach"));
  await expect(page.getByText("Jemand anderes hat diesen Plan inzwischen geändert.")).toHaveCount(0);
});

test("Karten gleiten — ohne Bewegung bei prefers-reduced-motion", async ({ page }) => {
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  await neuerPlan(page, "e2e Gleiten");
  await ersteStelle(page, "EL");
  const karte = karten(page).first();
  await expect.poll(() => karte.evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0.22s");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => karte.evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
});

test("Tablet: neue Karten liegen nie unter dem Flyin, fünf Stellen passen eingepasst ins Bild (Entscheidung 18)", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.emulateMedia({ reducedMotion: "reduce" }); // Lagen messen ohne laufende Übergänge
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  await neuerPlan(page, "e2e Flyinlage");
  await ersteStelle(page, "EL");
  for (const titel of ["EA 1", "EA 2", "EA 3", "EA 4"]) {
    await page.keyboard.press("Enter"); // fertig → Fläche
    if (titel !== "EA 1") await page.keyboard.press("ArrowUp"); // zurück zur EL
    await page.keyboard.press("n");
    await speichertNach(page, () => flyinTitel(page).fill(titel));
    // die neue Karte steht rechts außen am Bus — und trotzdem links vom Flyin
    const karte = (await page.locator("[data-griffe] .kp-griffe-karte").boundingBox())!;
    const flyin = (await page.locator("[data-flyin-stelle]").boundingBox())!;
    expect(karte.x + karte.width, `${titel} unter dem Flyin`).toBeLessThanOrEqual(flyin.x);
    // und die Ansicht ist dabei eingepasst geblieben (Kritik: kein Einfrieren beim ersten Anlegen)
    await expect(page.locator(".kp-betrachter")).toHaveAttribute("data-eingepasst", "true");
  }
  await page.keyboard.press("Escape");
  const rahmen = (await page.locator(".kp-betrachter").boundingBox())!;
  for (const k of await karten(page).all()) {
    const b = (await k.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(rahmen.x);
    expect(b.x + b.width).toBeLessThanOrEqual(rahmen.x + rahmen.width);
    expect(b.y + b.height).toBeLessThanOrEqual(rahmen.y + rahmen.height);
  }
});

test("gezoomt: Enter holt die Karte an den freien Rand neben dem Flyin — nicht weiter (U10, Entscheidung 18)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" }); // Lagen messen ohne laufende Übergänge
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  const speicherungen: string[] = [];
  page.on("response", (r) => { if (istSpeichern(r)) speicherungen.push(r.url()); });
  // Seed-Plan nur ansehen: Auswählen, Zoomen und Flyin öffnen schreibt nichts
  await oeffneEditor(page, () => page.goto(url("/p/beispiel-openr-2022-07-01")));
  const lagen = await karten(page).evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-karte")!, r: e.getBoundingClientRect().right })));
  const rechts = lagen.reduce((a, c) => (c.r > a.r ? c : a)).id;
  await klickeWennRuhig(page.locator(`.kp-betrachter [data-karte="${rechts}"]`));
  await page.keyboard.press("+");
  await page.keyboard.press("+");
  await expect(page.locator(".kp-betrachter")).toHaveAttribute("data-eingepasst", "false");
  await page.keyboard.press("Enter");
  await expect(flyinTitel(page)).toBeVisible();
  const rahmen = (await page.locator(".kp-betrachter").boundingBox())!;
  const flyin = (await page.locator("[data-flyin-stelle]").boundingBox())!;
  await expect.poll(async () => {
    const k = (await page.locator(`[data-griffe="${rechts}"] .kp-griffe-karte`).boundingBox())!;
    // rechte Kante der Karte genau GRIFF_RAND.seite (16 px) vor dem rechten Innenrand der Fläche
    return Math.round(rahmen.x + rahmen.width - 1 - 16 - (k.x + k.width));
  }).toBeGreaterThanOrEqual(-2);
  const k = (await page.locator(`[data-griffe="${rechts}"] .kp-griffe-karte`).boundingBox())!;
  expect(rahmen.x + rahmen.width - 1 - 16 - (k.x + k.width), "nicht weiter nach links als nötig").toBeLessThanOrEqual(2);
  expect(k.x + k.width, "neben dem Flyin").toBeLessThanOrEqual(flyin.x);
  await page.keyboard.press("Escape");
  expect(speicherungen, "am Seed-Plan wurde gespeichert").toEqual([]);
});

test("Auswahlleiste: eingepasst über keinem Planelement — Desktop ohne und mit Flyin, Tablet (Phase 4, Entscheidung 15)", async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  const speicherungen: string[] = [];
  page.on("response", (r) => { if (istSpeichern(r)) speicherungen.push(r.url()); });
  type Kasten = { x: number; y: number; width: number; height: number };
  const schneidet = (a: Kasten, b: Kasten) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const fall of [{ width: 1440, height: 900, flyin: false }, { width: 1440, height: 900, flyin: true }, { width: 1024, height: 768, flyin: false }]) {
    await page.setViewportSize({ width: fall.width, height: fall.height });
    await oeffneEditor(page, () => page.goto(url("/p/beispiel-openr-2022-07-01?ansicht=diagramm")));
    for (const id of ["fuekw", "ea1", "ea2", "ea4", "el"]) {
      const was = `${id} bei ${fall.width}${fall.flyin ? " mit Flyin" : ""}`;
      await klickeWennRuhig(page.locator(`.kp-betrachter [data-karte="${id}"]`));
      if (fall.flyin) { await klickeWennRuhig(page.locator('[data-griff="bearbeiten"]')); await expect(flyinTitel(page)).toBeVisible(); }
      await expect(page.locator(".kp-betrachter")).toHaveAttribute("data-eingepasst", "true");
      const leiste = (await page.locator(".kp-auswahlleiste").boundingBox())!;
      const elemente = await page.locator(".kp-betrachter [data-karte], .kp-betrachter [data-einheit], .kp-betrachter [data-sechseck]").evaluateAll((els) =>
        els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, name: e.getAttribute("data-karte") ?? e.getAttribute("data-einheit") ?? e.getAttribute("data-sechseck") ?? "?" }; }));
      for (const e of elemente) expect(schneidet(leiste, e), `Auswahlleiste über ${e.name} (${was})`).toBe(false);
      const umschalter = page.locator(`.kp-betrachter [data-karte="${id}"] [data-umschalter], .kp-betrachter [data-umschalter="${id}"]`).first();
      if (await umschalter.count()) {
        const u = (await umschalter.boundingBox())!;
        const trifft = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("[data-umschalter]") !== null, [u.x + u.width / 2, u.y + u.height / 2]);
        expect(trifft, `Einklapp-Umschalter treffbar (${was})`).toBe(true);
      }
      await page.keyboard.press("Escape");
      if (fall.flyin) await page.keyboard.press("Escape");
    }
  }
  expect(speicherungen, "am Seed-Plan wurde gespeichert").toEqual([]);
});

test("Auswahlleiste am Telefon: „Bearbeiten“ und „+ Unterstelle“ liegen ganz im Bildschirm (Phase 4, Entscheidung 15)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  await oeffneEditor(page, () => page.goto(url("/p/beispiel-openr-2022-07-01?ansicht=diagramm")));
  await klickeWennRuhig(page.locator('.kp-betrachter [data-karte="ea1"]'));
  for (const griff of ["bearbeiten", "unter"]) {
    const b = (await page.locator(`.kp-auswahlleiste [data-griff="${griff}"]`).boundingBox())!;
    expect(b.x, `${griff}: links`).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, `${griff}: rechts`).toBeLessThanOrEqual(390);
  }
  await expect(page.locator(".kp-auswahl-name")).toBeHidden();
  await page.keyboard.press("Escape");
});

test("Drucken aus dem Editor zeigt den gerade getippten Stand", async ({ page, context }) => {
  await context.addInitScript(() => { window.print = () => {}; });
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  await neuerPlan(page, "e2e Drucken");
  await ersteStelle(page, "EL");
  await flyinTitel(page).fill("Druckprobe"); // bewusst ohne auf das Autosave zu warten
  const gespeichert = page.waitForResponse(istSpeichern); // Drucken speichert vorher (Entscheidung 12)
  const neueSeite = context.waitForEvent("page");
  await klickeWennRuhig(page.getByRole("button", { name: "Weitere Druckformate" }));
  await klickeWennRuhig(page.getByRole("menuitem", { name: "A3 quer", exact: true }));
  expect((await gespeichert).status()).toBe(200);
  const druck = await neueSeite;
  await druck.waitForURL(/\/druck\/a3$/);
  await warteAufGestreamteInhalte(druck);
  await expect(druck.locator("svg.kp-blatt")).toContainText("Druckprobe");
  await druck.close();
});

/**
 * SICHTPRÜFUNG (Umsetzungsplan Phase 2, Task 16): hell und dunkel über das Cookie `iuk-theme-pref`
 * (nie `emulateMedia({ colorScheme })` — die Suite löst das Thema über `<html data-theme>` auf).
 * Am Telefon öffnet der Editor ohne Parameter in der Gliederung (Phase 3); die Diagrammfotos wählen es ausdrücklich.
 * Mit `KOMMPLAN_FOTOS=<ordner>` fährt er alle drei Breiten und legt 48 Fotos ab; OHNE (also in der
 * CI) fährt er nur die Telefonbreite in beiden Modi, schießt keine Fotos und sichert nur zu — so
 * bleibt der auf rund 170 s ausbalancierte Eimer (scripts/e2e-gruppen.test.ts) nicht hängen.
 * Zugesichert wird: kein waagerechtes Überlaufen; die Griffe der gewählten Karte GANZ im Bild und
 * ganz in der Fläche — auch an der äußersten linken und rechten Karte; und am Seed-Plan kein
 * einziger Speicheraufruf (Review Focus 6: Ansehen und Flyins öffnen schreibt nichts).
 */
const BREITEN = [{ name: "desktop", width: 1440, height: 900 }, { name: "tablet", width: 1024, height: 768 }, { name: "telefon", width: 390, height: 844 }] as const;
const FOTOS = process.env.KOMMPLAN_FOTOS;

async function ganzInDerFlaeche(page: Page, el: Locator, was: string): Promise<void> {
  await el.scrollIntoViewIfNeeded(); // die Auswahlleiste scrollt am Telefon waagerecht (Phase 4, Entscheidung 15)
  await expect(el, was).toBeInViewport({ ratio: 1 });
  const rahmen = (await page.locator(".kp-betrachter").boundingBox())!;
  const b = (await el.boundingBox())!;
  expect(b.y, `${was}: oben`).toBeGreaterThanOrEqual(rahmen.y);
  expect(b.x, `${was}: links`).toBeGreaterThanOrEqual(rahmen.x);
  expect(b.x + b.width, `${was}: rechts`).toBeLessThanOrEqual(rahmen.x + rahmen.width);
  expect(b.y + b.height, `${was}: unten`).toBeLessThanOrEqual(rahmen.y + rahmen.height);
}

test("Bildschirmfotos: Liste, Editor mit Auswahl, Flyins — hell und dunkel, drei Breiten", async ({ page, context }, testInfo) => {
  test.setTimeout(FOTOS ? 240_000 : 90_000);
  const ordner = FOTOS ?? testInfo.outputPath("fotos");
  if (FOTOS) mkdirSync(ordner, { recursive: true });
  await page.emulateMedia({ reducedMotion: "reduce" }); // Lagen ohne laufende Übergänge messen
  await devLogin(page, { host: HOST, groups: ADMIN, callbackPath: "/" });
  const leerId = await neuerPlan(page, "e2e Fotos leer");
  // Eigener Plan für die Titelvorschläge der Gliederung — nie am Seed-Plan tippen (Review Focus 6, Phase 2).
  const vorschlagId = await neuerPlan(page, "e2e Fotos Vorschläge");
  const foto = async (name: string) => { if (FOTOS) await page.screenshot({ path: `${ordner}/${name}.png`, animations: "disabled" }); };
  const ohneUeberlauf = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const breiten = FOTOS ? BREITEN : [BREITEN[2]];

  for (const modus of ["light", "dark"] as const) {
    await context.addCookies([{ name: "iuk-theme-pref", value: modus, url: url("/") }]);
    for (const b of breiten) {
      await page.setViewportSize({ width: b.width, height: b.height });
      const n = `${b.name}-${modus}`;

      await page.goto(url("/"));
      await warteAufSpaltenaufteilung(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", modus);
      await ohneUeberlauf();
      await foto(`liste-${n}`);
      // Phase 4: Archiv, Bibliothek, Einstellungen — je ohne waagerechten Überlauf
      await page.goto(url("/archiv"));
      await warteAufSpaltenaufteilung(page);
      await ohneUeberlauf();
      await foto(`archiv-${n}`);
      await page.goto(url("/bibliothek"));
      await warteAufSpaltenaufteilung(page);
      await ohneUeberlauf();
      await foto(`bibliothek-stellen-${n}`);
      await klickeWennRuhig(page.getByRole("tab", { name: /^Einheiten/ }));
      await expect(page.getByRole("button", { name: "CSV importieren" })).toBeVisible();
      await ohneUeberlauf();
      await foto(`bibliothek-einheiten-${n}`);
      await klickeWennRuhig(page.getByRole("tab", { name: /^Stellen/ }));
      await klickeWennRuhig(page.getByRole("button", { name: "Neue Stelle" }));
      await expect(page.locator(".kp-flyin").getByRole("form", { name: "Stelle der Bibliothek" })).toBeInViewport({ ratio: 0.5 });
      await expect(page.locator(".kp-flyin").getByLabel("Titel", { exact: true })).toBeFocused();
      await ohneUeberlauf();
      await foto(`bibliothek-flyin-${n}`);
      await page.keyboard.press("Escape");
      if (FOTOS && n === "desktop-light") {
        // eine Stelle mit 500 Zeichen Notiz: keine Spalte rutscht aus dem Bild (Zellentext); danach wieder gelöscht
        const lang = `e2e Lang ${Math.random().toString(36).slice(2, 7)}`;
        await klickeWennRuhig(page.getByRole("button", { name: "Neue Stelle" }));
        const formular = page.locator(".kp-flyin").getByRole("form", { name: "Stelle der Bibliothek" });
        await formular.getByLabel("Titel", { exact: true }).fill(lang);
        await formular.getByLabel("Notiz", { exact: true }).fill("Notiz ".repeat(84).slice(0, 500));
        const anlage = page.waitForResponse((r) => istAktion(r) && rumpf(r).includes(lang));
        await klickeWennRuhig(formular.getByRole("button", { name: "Speichern", exact: true }));
        await anlage;
        await expect(page.getByRole("table", { name: "Stellen" }).getByText(lang)).toBeVisible();
        await ohneUeberlauf();
        await foto("bibliothek-lang-desktop");
        await klickeWennRuhig(page.getByRole("table", { name: "Stellen" }).getByRole("button", { name: lang }));
        await klickeWennRuhig(page.locator(".kp-flyin").getByRole("button", { name: "Löschen" }));
        const weg = page.waitForResponse((r) => istAktion(r) && rumpf(r).includes('"stelle"'));
        await klickeWennRuhig(page.locator(".ant-popover, .ant-popconfirm").getByRole("button", { name: "Löschen" }));
        await weg;
      }
      await page.goto(url("/einstellungen"));
      await warteAufSpaltenaufteilung(page);
      await ohneUeberlauf();
      await foto(`einstellungen-${n}`);
      if (FOTOS && b.name === "desktop") {
        await page.goto(url("/p/beispiel-openr-2022-07-01/druck/a4"));
        await expect(page.locator("svg.kp-blatt").first()).toBeVisible();
        await foto(`druck-${n}`);
      }
      await page.goto(url("/"));
      await warteAufSpaltenaufteilung(page);
      await klickeWennRuhig(page.getByRole("button", { name: "Neu", exact: true }));
      // ganz eingeschoben, sonst fotografiert der Test die Schublade mitten in der Einblendung
      await expect(page.getByRole("form", { name: "Neuer Plan" })).toBeInViewport({ ratio: 1 });
      await foto(`neu-${n}`);

      await oeffneEditor(page, () => page.goto(url(`/p/${leerId}?ansicht=diagramm`)));
      await foto(`leer-${n}`);
      // Hinweis nach Entf IN der Fläche (Entscheidung 19) — am eigenen Plan, der danach wieder leer ist
      await klickeWennRuhig(page.getByRole("button", { name: "Erste Stelle anlegen" }));
      await expect(flyinTitel(page)).toBeFocused();
      await page.keyboard.press("Enter"); // „fertig“ behält die leere Stelle; Esc verwürfe sie (unberührt)
      await expect(page.locator(".kp-betrachter")).toBeFocused();
      await speichertNach(page, () => page.keyboard.press("Delete"));
      await expect(page.locator(".kp-betrachter [data-meldung]")).toContainText("gelöscht");
      await foto(`hinweis-${n}`);

      // Seed-Plan nur ANSEHEN und auswählen, nie ändern (Task 15, Kopf) — jeder Speicheraufruf wäre ein Befund
      const speicherungen: string[] = [];
      const zaehle = (r: Response) => { if (istSpeichern(r)) speicherungen.push(r.url()); };
      page.on("response", zaehle);
      await oeffneEditor(page, () => page.goto(url("/p/beispiel-openr-2022-07-01?ansicht=diagramm")));
      await ohneUeberlauf();
      await foto(`editor-${n}`);
      // ea2: Unterstelle mit Geschwistern und Einheiten — zeigt alle Griffe (el wäre eine Seitenstelle)
      await klickeWennRuhig(page.locator('.kp-betrachter [data-karte="ea2"]'));
      await expect(page.locator('[data-griffe="ea2"]')).toBeVisible();
      await ganzInDerFlaeche(page, page.getByRole("group", { name: /^Auswahl:/ }), "Auswahlleiste ea2");
      await foto(`auswahl-${n}`);
      // Phase 4: die Auswahlleiste neben dem offenen Flyin
      await klickeWennRuhig(page.locator('[data-griff="bearbeiten"]'));
      await expect(flyinTitel(page)).toBeVisible();
      await foto(`auswahl-flyin-${n}`);
      await page.keyboard.press("Escape");
      // die äußerste linke und rechte Karte: ihre Griffe in der Auswahlleiste ganz im Bild (Kritik)
      const lagen = await page.locator(".kp-betrachter [data-karte]").evaluateAll((els) =>
        els.map((e) => ({ id: e.getAttribute("data-karte")!, x: e.getBoundingClientRect().x })));
      const aussen = [lagen.reduce((a, c) => (c.x < a.x ? c : a)).id, lagen.reduce((a, c) => (c.x > a.x ? c : a)).id];
      for (const id of aussen) {
        // Erst abwählen (Esc), dann
        // eingepasst (0) — so sind auch die äußeren Karten im Bild und klickbar.
        await page.keyboard.press("Escape");
        await page.keyboard.press("0");
        await klickeWennRuhig(page.locator(`.kp-betrachter [data-karte="${id}"]`));
        for (const g of await page.locator(`[data-griffe="${id}"] [data-griff]`).all()) {
          await ganzInDerFlaeche(page, g, `Griff ${await g.getAttribute("data-griff")} an ${id}`);
        }
      }
      await klickeWennRuhig(page.locator('.kp-betrachter [data-karte="ea2"]'));
      await klickeWennRuhig(page.locator('[data-griff="bearbeiten"]'));
      await expect(flyinTitel(page)).toBeVisible();
      await ohneUeberlauf();
      await foto(`flyin-stelle-${n}`);
      // Phase 4: „Aus Bibliothek" oben im Flyin
      await page.locator(".kp-flyin").getByText("Aus Bibliothek", { exact: true }).scrollIntoViewIfNeeded();
      await foto(`flyin-stelle-bibliothek-${n}`);
      await page.keyboard.press("Escape");
      await klickeWennRuhig(page.getByRole("button", { name: "Plan und Verbindungen" }));
      await expect(page.locator('fieldset[aria-label="Planangaben"]')).toBeVisible();
      await foto(`flyin-plan-${n}`);
      await page.keyboard.press("Escape");
      await oeffneEditor(page, () => page.goto(url("/p/beispiel-openr-2022-07-01?ansicht=gliederung")));
      await expect(page.getByRole("list", { name: "Gliederung" })).toBeVisible();
      await ohneUeberlauf();
      await foto(`gliederung-${n}`);
      await page.locator('[data-zeile="ea2"] input[name="titel"]').focus();
      await foto(`gliederung-auswahl-${n}`);
      // Phase 4: Titelvorschläge aus der Bibliothek — am EIGENEN Plan (dessen Speicherungen zählen nicht gegen den Seed-Plan)
      page.off("response", zaehle);
      await oeffneEditor(page, () => page.goto(url(`/p/${vorschlagId}?ansicht=gliederung`)));
      const erste = page.getByRole("button", { name: "Erste Stelle anlegen" });
      if (await erste.isVisible()) await klickeWennRuhig(erste);
      const titelErste = page.locator('.kp-gliederung [data-zeile] input[name="titel"]').first();
      await titelErste.click();
      // jede Runde ein anderer Text, sonst speichert die zweite Runde nichts (gleicher Stand)
      const tipp = (await titelErste.inputValue()) === "Leit" ? "Leits" : "Leit";
      await speichertNach(page, () => titelErste.fill(tipp));
      await expect(page.locator(".kp-gliederung .kp-g-vorschlaege")).toBeVisible();
      await ohneUeberlauf();
      await foto(`gliederung-vorschlag-${n}`);
      const einheitenKnopf = page.locator(".kp-gliederung [data-zeile] .kp-g-einheitenzahl").first();
      await klickeWennRuhig(einheitenKnopf);
      await expect(page.getByLabel("Einheiten aus der Bibliothek").first()).toBeVisible();
      await ohneUeberlauf();
      await foto(`gliederung-einheiten-bib-${n}`);
      await klickeWennRuhig(einheitenKnopf);
      if (b.name === "telefon") {
        // eine Zeile der Ebene 8 per eingefügter, eingerückter Liste — die Vorschläge rücken nicht doppelt ein
        const liste = Array.from({ length: 8 }, (_, i) => `${"\t".repeat(i)}Ebene ${i + 1}`).join("\n");
        await titelErste.click();
        await speichertNach(page, () => titelErste.evaluate((el, text) => {
          const dt = new DataTransfer();
          dt.setData("text/plain", text);
          el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
        }, liste));
        await expect(page.locator(".kp-gliederung input:focus")).toHaveValue("Ebene 8");
        await speichertNach(page, () => page.locator(".kp-gliederung input:focus").fill("Leit"));
        await expect(page.locator(".kp-gliederung .kp-g-vorschlaege")).toBeVisible();
        await ohneUeberlauf();
        await foto(`gliederung-vorschlag-tief-${n}`);
      }
      page.on("response", zaehle);
      if (b.name === "telefon") {
        await oeffneEditor(page, () => page.goto(url("/p/beispiel-openr-2022-07-01")));
        await expect(page.getByRole("list", { name: "Gliederung" })).toBeVisible(); // ohne Parameter: Gliederung
        await expect(page.locator(".kp-betrachter")).toBeHidden();
        await foto(`telefon-standard-${n}`);
      }
      page.off("response", zaehle);
      expect(speicherungen, "am Seed-Plan wurde gespeichert").toEqual([]);
    }
  }
});
