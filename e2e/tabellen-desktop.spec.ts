import { test, expect, type Page } from "@playwright/test";
import { devLogin, E2E_PORT, warteAufSpaltenaufteilung } from "./fixtures";
import { E2E_TAFEL_FAHRZEUG_ID } from "./helpers/fahrzeuge";

/*
 * KEINE TABELLE RAGT BEI 1280PX ÜBER IHREN RAHMEN (IDA-393).
 *
 * Anlass: der UX-Durchgang vom 10.11.2026 maß bei 1280px auf 29 Seiten Tabellen, deren rechte
 * Seite — fast immer Status und Aktionen — nur über waagerechtes Scrollen erreichbar war, ohne
 * dass irgendetwas darauf hinwies. Waagerechtes Scrollen ist für schmale Geräte gedacht, nicht
 * für einen Laptop (`docs/design/README.md`, „Mobil — ein Breakpoint").
 *
 * Gemessen wird je sichtbarer Tabelle ihr Scrollcontainer: `scrollWidth` gegen `clientWidth`.
 * Das Vorbild ist die Überlaufprüfung fürs Telefon (`ueberlauf-mobil.spec.ts`); ein Fehlschlag
 * nennt Seite, Tabelle, Überstand und die Spaltenbreiten.
 *
 * ⚠️ DIE DATEN SIND DIE DER E2E-DATENBANK, nicht die von `pnpm seed:lokal`. Wo sie leer ist,
 * zeigt die Seite eine Leerkarte statt einer Tabelle; solche Seiten stehen in `OHNE_TABELLE`, jede
 * andere Seite ohne sichtbare Tabelle schlägt fehl. Die volle Messung mit Demodaten steht in den
 * Notizen von IDA-393.
 */

const GRUPPEN = [
  "admin", "lagerbuch-admin", "files-admin", "feedback-admin", "kommplan-admin", "helfer-admin",
  "fahrzeuge-admin", "schichtplan-admin", "gemeinschaft-admin", "uav-admin", "einsatzbuch-nutzer",
  "aufgaben-nutzer", "radio-admin", "wartung-admin", "verpflegung-admin", "qr-admin", "helfer-nutzer",
  "kommplan-nutzer", "feedback-nutzer", "wartung-nutzer", "verpflegung-nutzer",
].join(",");

/** Die Verwaltungsseiten mit Tabellen, je Modul. `klick` öffnet eine Detailseite aus der ersten Zeile. */
const SEITEN: Record<string, readonly (string | { pfad: string; klick: string })[]> = {
  lagerbuch: [
    "/verwaltung/artikel", "/verwaltung/bz",
    "/verwaltung/checks", "/verwaltung/fahrzeuge/e2e-verfall-fahrzeug?reiter=liste",
    "/verwaltung/inventur", "/verwaltung/lagerorte", "/verwaltung/sauerstoff", "/verwaltung/tokens",
    "/verwaltung/geraete", "/verwaltung/maengel", "/verwaltung/journal", "/verwaltung/verfall",
    "/verwaltung/checklisten", "/verwaltung/entnahmebox",
  ],
  gemeinschaft: ["/mitglieder", "/vermietung/anfragen", "/projekte"],
  files: ["/", "/posteingang", "/zugangslinks"],
  // Tafel und Akte mit dem Fahrzeug aus `seed-fahrzeuge.ts`: Termine bis über 1000 Tage überfällig (IDA-474).
  // IDA-490: Meldungen und Checks, mit Meldung und Check aus demselben Seed (die Detailseiten tragen keine Tabelle).
  fahrzeuge: ["/", "/erstimport", "/tafel", `/fahrzeug/${E2E_TAFEL_FAHRZEUG_ID}`, "/meldungen", "/checks"],
  helfer: ["/abgleich"],
  wartung: ["/pruefungen", "/maengel", "/gruppen"],
  verpflegung: ["/artikel", "/bestand", "/mhd", "/buchungen", "/orte", "/links"],
  radio: ["/admin/zugaenge", "/admin/geraete", "/admin/ausleihen", "/admin/versionen"],
  portal: ["/admin", "/admin/audit"],
  uav: ["/admin", "/admin/katalog"],
  // `/routinen` braucht eine koordinierende Person aus der Modul-Datenbank, keine Gruppe.
  aufgaben: ["/personen", "/archiv"],
  kommplan: ["/", "/archiv", "/bibliothek"],
  einsatzbuch: ["/stammdaten", "/rechner"],
};

/** Seiten, die mit der E2E-Datenbank eine Leerkarte statt einer Tabelle zeigen (Stand 10.11.2026). */
const OHNE_TABELLE = new Set<string>([
  "aufgaben/archiv", "einsatzbuch/rechner", "einsatzbuch/stammdaten", "files/",
  "files/posteingang", "files/zugangslinks", "gemeinschaft/mitglieder", "gemeinschaft/projekte",
  "helfer/abgleich", "kommplan/archiv",
  // IDA-538: Zeilen statt Tabellen.
  "lagerbuch/verwaltung/artikel", "lagerbuch/verwaltung/bz", "lagerbuch/verwaltung/checklisten",
  "lagerbuch/verwaltung/checks", "lagerbuch/verwaltung/entnahmebox", "lagerbuch/verwaltung/geraete",
  "lagerbuch/verwaltung/journal", "lagerbuch/verwaltung/lagerorte", "lagerbuch/verwaltung/maengel",
  "lagerbuch/verwaltung/sauerstoff", "lagerbuch/verwaltung/tokens", "lagerbuch/verwaltung/verfall",
  "verpflegung/artikel", "verpflegung/bestand",
  "verpflegung/buchungen", "verpflegung/links", "verpflegung/mhd", "verpflegung/orte",
  "wartung/maengel", "wartung/pruefungen",
]);

async function tabellenUeberstand(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll(".ant-table-wrapper")]
      .filter((w) => w.getClientRects().length > 0 && w.getBoundingClientRect().width > 0)
      .map((w) => {
        const scroller = w.querySelector(".ant-table-content, .ant-table-body") ?? w.querySelector(".ant-table-container");
        const ueber = scroller ? scroller.scrollWidth - scroller.clientWidth : 0;
        const rechts = w.getBoundingClientRect().right - document.documentElement.clientWidth;
        const spalten = [...w.querySelectorAll("thead th")]
          .filter((th) => th.getBoundingClientRect().width > 0)
          .map((th) => `${(th.textContent ?? "").trim().slice(0, 16) || "·"} ${Math.round(th.getBoundingClientRect().width)}`);
        // Welche Zelle eine Spalte breit macht: die breiteste je Spalte, gekürzt.
        const breiteste = [...w.querySelectorAll("tbody tr")].reduce<Record<number, { b: number; t: string }>>((acc, tr) => {
          [...tr.children].forEach((td, i) => {
            const b = (td as HTMLElement).scrollWidth;
            if (!acc[i] || b > acc[i].b) acc[i] = { b, t: (td.textContent ?? "").trim().slice(0, 24) };
          });
          return acc;
        }, {});
        const zellen = Object.values(breiteste).map((z) => `„${z.t}" ${z.b}`);
        return { name: w.querySelector("table")?.getAttribute("aria-label") ?? "", ueber, rechts, spalten, zellen };
      }));
}

test.describe("Tabellen bei 1280px", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const [modul, seiten] of Object.entries(SEITEN)) {
    test(`${modul}: keine Tabelle ragt über ihren Rahmen`, async ({ page }) => {
      test.setTimeout(180_000);
      await devLogin(page, { host: `${modul}.localtest.me`, groups: GRUPPEN });
      const fehler: string[] = [];
      for (const seite of seiten) {
        const { pfad, klick } = typeof seite === "string" ? { pfad: seite, klick: undefined } : seite;
        const antwort = await page.goto(`http://${modul}.localtest.me:${E2E_PORT}${pfad}`);
        expect(antwort?.status(), `${modul}${pfad}: HTTP-Status`).toBeLessThan(400);
        await warteAufSpaltenaufteilung(page);
        let wo = `${modul}${pfad}`;
        if (klick) {
          const ziel = page.locator(klick).first();
          if ((await ziel.count()) === 0) continue;
          await ziel.click();
          await page.waitForURL((u) => u.pathname !== pfad);
          await warteAufSpaltenaufteilung(page);
          wo = `${modul}${new URL(page.url()).pathname}`;
        }
        const tabellen = await tabellenUeberstand(page);
        // Eine Seite ohne Tabelle bestünde die Prüfung still — sie muss in OHNE_TABELLE stehen.
        if (tabellen.length === 0 && !OHNE_TABELLE.has(wo)) fehler.push(`${wo}: keine Tabelle sichtbar`);
        // Auch ohne Tabelle darf nichts waagerecht herausragen.
        const seitlich = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (seitlich > 1) fehler.push(`${wo}: Seite ${seitlich}px zu breit`);
        for (const t of tabellen) {
          if (t.ueber > 1 || t.rechts > 1) {
            fehler.push(`${wo} [${t.name}] ${Math.max(t.ueber, t.rechts)}px zu breit — ${t.spalten.join(" · ")} — breiteste Zellen: ${t.zellen.join(" · ")}`);
          }
        }
      }
      expect(fehler, fehler.join("\n")).toEqual([]);
    });
  }
});
