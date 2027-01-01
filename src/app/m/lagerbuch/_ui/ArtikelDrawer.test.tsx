// @vitest-environment jsdom

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickElement,
  clickPortal,
  existsPortal,
  mount,
  queryPortal,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import { ArtikelDrawer } from "./ArtikelDrawer";
import { HANDLAGER_ID } from "../_lib/konstanten";
import { optionTrifft } from "@/core/formular/auswahl";
import { ConfigProvider } from "antd";
import { AUSWAHL_VORGABEN } from "@/core/formular/auswahl";

/*
 * IDA-235: jeder Fall waehlt jetzt erst Reiter und Buchungsart, und im
 * parallelen Lauf der ganzen Modul-Suite stand der langsamste bei 5,06 s —
 * knapp ueber Vitests Vorgabe. Die 20 s, die hier frueher eigens standen, sind
 * seit IDA-244 ein Budget fuer jede jsdom-Datei (`vitest.setup.ts`,
 * `DOM_ZEITBUDGET_MS`): mehr Zeit, nicht weniger Pruefung.
 */

const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);

const mocks = vi.hoisted(() => ({
  getDetail: vi.fn(),
  updateArtikel: vi.fn(),
  setArtikelAktiv: vi.fn(),
  bucheZugang: vi.fn(),
  bucheEntnahme: vi.fn(),
  bucheUmlagerung: vi.fn(),
  pruefeLoeschbar: vi.fn(),
  loescheElement: vi.fn(),
  deaktiviereElement: vi.fn(),
  stelleAufStueckUm: vi.fn(),
}));

vi.mock("../_actions/packung", () => ({
  stelleAufStueckUm: (...args: unknown[]) => mocks.stelleAufStueckUm(...args),
}));

vi.mock("../_actions/detail", () => ({
  getDetail: (...args: unknown[]) => mocks.getDetail(...args),
}));

vi.mock("../_actions/artikel", () => ({
  updateArtikel: (...args: unknown[]) => mocks.updateArtikel(...args),
  setArtikelAktiv: (...args: unknown[]) => mocks.setArtikelAktiv(...args),
}));

vi.mock("../_actions/buchung", () => ({
  bucheZugang: (...args: unknown[]) => mocks.bucheZugang(...args),
  bucheEntnahme: (...args: unknown[]) => mocks.bucheEntnahme(...args),
  bucheUmlagerung: (...args: unknown[]) => mocks.bucheUmlagerung(...args),
}));

vi.mock("../_actions/loeschen", () => ({
  pruefeLoeschbar: (...args: unknown[]) => mocks.pruefeLoeschbar(...args),
  loescheElement: (...args: unknown[]) => mocks.loescheElement(...args),
  deaktiviereElement: (...args: unknown[]) => mocks.deaktiviereElement(...args),
}));

const DETAIL = {
  artikel: {
    id: "a1",
    name: "Kompressen steril",
    einheit: "Stk",
    fach: "A1",
    mindestbestand: 20,
    aktiv: true,
    bestand: 7,
  },
  // Absichtlich NICHT alphabetisch: diese Reihenfolge kommt bereits als FEFO
  // vom Server und darf in der Insel nicht erneut sortiert werden.
  chargen: [
    {
      id: "c-fefo-1",
      chargenNr: "ZZZ-ALT",
      verfall: "2026-12",
      rest: 4,
      // DRK-297, Aufgabe 11: `restGesamt` und `orte` liegen ausschliesslich
      // im Handlager-Bereich — dieselbe Zahl wie `rest`.
      restGesamt: 4,
      orte: [{ id: HANDLAGER_ID, name: "Handlager", menge: 4, zugangshinweis: null }],
      ampel: "gelb" as const,
      text: "fällig 12/26",
    },
    {
      id: "c-fefo-2",
      chargenNr: "AAA-NEU",
      verfall: "2027-03",
      rest: 3,
      restGesamt: 3,
      orte: [{ id: HANDLAGER_ID, name: "Handlager", menge: 3, zugangshinweis: null }],
      ampel: "gruen" as const,
      text: "bis 03/27",
    },
  ],
  historie: [
    {
      id: "b1",
      ts: new Date("2026-08-01T10:00:00Z"),
      typ: "entnahme",
      menge: -3,
      kommentar: null,
      quelleName: "RTW 1 Karte",
      ortName: "Handlager",
      ortStandort: { name: "Handlager", typ: "lager" as const, kennung: null, einheitenart: null },
    },
  ],
  mehrVorhanden: true,
  // DRK-297 — nur die Wurzel: die Zugangsform bekommt hier ihr Ziel
  // vorbelegt (`detail.zielOrte.length === 1`), sonst muesste jeder Test in
  // dieser Datei erst einen Schrank waehlen.
  zielOrte: [
    { id: HANDLAGER_ID, name: "Handlager (ohne Schrank)", zugangshinweis: null },
  ],
  // DRK-338 — hier nur die Wurzel: das Umlagern braucht ZWEI Orte und zeigt
  // in dieser Vorrichtung deshalb bloss seinen Hinweis. Die eigene Vorrichtung
  // mit Schraenken steht unten bei den DRK-338-Faellen.
  handlagerOrtIds: [HANDLAGER_ID],
};

const DETAIL_NACH_ZUGANG = {
  ...DETAIL,
  artikel: { ...DETAIL.artikel, bestand: 12 },
  chargen: [
    {
      ...DETAIL.chargen[0],
      rest: 9,
      restGesamt: 9,
      orte: [{ id: HANDLAGER_ID, name: "Handlager", menge: 9, zugangshinweis: null }],
    },
    DETAIL.chargen[1],
  ],
};

const FAHRZEUGE = [
  { id: "f1", name: "RTW 1", kennung: "UE-RK 1234", einheitenart: "fahrzeug" as const },
  { id: "f2", name: "MTW Bereitschaft", kennung: null, einheitenart: "fahrzeug" as const },
  // DRK-309: eine TASCHE, deren Name das Wort „Tasche" NICHT enthaelt — sonst
  // waere die Suche nach der Art nicht von der Suche nach dem Namen zu
  // unterscheiden.
  { id: "t1", name: "Rucksack Betreuung", kennung: null, einheitenart: "tasche" as const },
];

async function warte(): Promise<void> {
  await act(async () => {
    await new Promise((fertig) => setTimeout(fertig, 0));
  });
}

async function warteAuf(pruefen: () => boolean, beschreibung: string): Promise<void> {
  for (let versuch = 0; versuch < 20; versuch++) {
    if (pruefen()) return;
    await warte();
  }
  throw new Error(`Nicht rechtzeitig sichtbar: ${beschreibung}`);
}

async function fillPortal(selector: string, wert: string): Promise<void> {
  const input = queryPortal<HTMLInputElement | HTMLTextAreaElement>(selector);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
  if (!setter) throw new Error(`Kein value-Setter am Prototyp von ${input.tagName}`);
  await act(async () => {
    setter.call(input, wert);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submitPortalForm(selector: string): Promise<void> {
  const form = queryPortal<HTMLFormElement>(selector);
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

async function selectOption(ariaLabel: string, text: string): Promise<void> {
  const input = queryPortal<HTMLInputElement>(`[aria-label='${ariaLabel}']`);
  if (!input.closest(".ant-select")) throw new Error(`Select nicht gefunden: ${ariaLabel}`);
  await act(async () => {
    input.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
  await warte();
  const option = Array.from(document.body.querySelectorAll<HTMLElement>(".ant-select-item-option"))
    .find((element) => (element.textContent ?? "").includes(text));
  if (!option) throw new Error(`Option nicht gefunden: ${text}`);
  await clickElement(option);
  await warte();
}

async function waehleVerfallsmonat(monat: string): Promise<void> {
  await clickElement(queryPortal("[aria-label='Verfallsmonat']"));
  await warte();
  const zelle = Array.from(document.body.querySelectorAll<HTMLElement>(".ant-picker-cell"))
    .find((element) => element.getAttribute("title") === monat);
  if (!zelle) throw new Error(`Monat nicht gefunden: ${monat}`);
  await clickElement(zelle);
  await warte();
}

async function drawerMounten(): Promise<void> {
  await mount(
    <ConfigProvider select={AUSWAHL_VORGABEN}><ArtikelDrawer id="a1" onSchliessen={() => {}} fahrzeuge={FAHRZEUGE} /></ConfigProvider>,
  );
  await warteAuf(
    () => (document.body.textContent ?? "").includes("Kompressen steril"),
    "geladener Artikel",
  );
}

/** Einen Reiter der Schublade waehlen (IDA-235). */
async function reiter(name: string): Promise<void> {
  const tab = Array.from(document.body.querySelectorAll<HTMLElement>("[role='tab']"))
    .find((element) => element.textContent === name);
  if (!tab) throw new Error(`Reiter nicht gefunden: ${name}`);
  await clickElement(tab);
  await warte();
}

/** Eine Buchungsart im Reiter „Buchen“ waehlen. */
async function buchungsart(name: "Zugang" | "Entnahme" | "Umlagern"): Promise<void> {
  const eintrag = Array.from(document.body.querySelectorAll<HTMLElement>(".ant-segmented-item"))
    .find((element) => element.textContent === name);
  const eingabe = eintrag?.querySelector<HTMLInputElement>("input");
  if (!eingabe) throw new Error(`Buchungsart nicht gefunden: ${name}`);
  await clickElement(eingabe);
  await warte();
}

async function zuBuchen(art?: "Zugang" | "Entnahme" | "Umlagern"): Promise<void> {
  await reiter("Buchen");
  if (art) await buchungsart(art);
}

async function knopfKlicken(text: string): Promise<void> {
  const knopf = Array.from(queryPortal(".ant-drawer-body").querySelectorAll<HTMLButtonElement>("button"))
    .find((element) => (element.textContent ?? "").trim() === text);
  if (!knopf) throw new Error(`Knopf nicht gefunden: ${text}`);
  await clickElement(knopf);
  await warte();
}

/** „Stammdaten“ → „Bearbeiten“. */
async function bearbeiten(): Promise<void> {
  await reiter("Stammdaten");
  await knopfKlicken("Bearbeiten");
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2027-01-15T10:00:00Z"));
  vi.clearAllMocks();
  vi.spyOn(window, "getComputedStyle")
    .mockImplementation((element) => getComputedStyleOhnePseudo(element));
  mocks.getDetail.mockResolvedValue({ ok: true, wert: DETAIL });
  mocks.updateArtikel.mockResolvedValue({ ok: true });
  mocks.setArtikelAktiv.mockResolvedValue({ ok: true });
  mocks.bucheZugang.mockResolvedValue({ ok: true });
  mocks.bucheEntnahme.mockResolvedValue({ ok: true, wert: { gebucht: 1 } });
  mocks.bucheUmlagerung.mockResolvedValue({ ok: true, wert: { umgelagert: 1 } });
  mocks.pruefeLoeschbar.mockResolvedValue({ ok: true, wert: { loeschbar: true } });
  mocks.loescheElement.mockResolvedValue({ ok: true });
  mocks.deaktiviereElement.mockResolvedValue({ ok: true });
});

afterEach(async () => {
  await unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/**
 * IDA-235 — DIE REITER. Vorher stand alles untereinander (13–18 Eingabefelder
 * beim Oeffnen, gemessen); jetzt ist „Übersicht" ein reiner Lese-Reiter, und
 * „Buchen" zeigt EIN Formular zur Zeit.
 */
describe("ArtikelDrawer: Dialog und Reiter", () => {
  it("benennt den Dialog ueber seinen Drawer-Titel mit dem Artikelnamen — ohne Stift", async () => {
    await drawerMounten();

    const dialog = queryPortal("[role='dialog']");
    const titelId = dialog.getAttribute("aria-labelledby");
    expect(titelId).toBeTruthy();
    expect(document.getElementById(titelId ?? "")?.textContent).toBe("Kompressen steril");
    // IDA-215 bearbeitete den Namen im Titel und speicherte beim Verlassen;
    // seit IDA-235 steht er unter „Stammdaten" → „Bearbeiten".
    expect(existsPortal(".ant-drawer-title [aria-label='Name ändern']")).toBe(false);
    expect(existsPortal(".ant-drawer-title textarea, .ant-drawer-title input")).toBe(false);
  });

  it("oeffnet auf „Übersicht“, ohne ein einziges Eingabefeld", async () => {
    await drawerMounten();

    expect(queryPortal("[role='tab'][aria-selected='true']").textContent).toBe("Übersicht");
    expect(queryPortal(".ant-drawer-body")
      .querySelectorAll("input:not([type='hidden']), textarea, [role='switch']")).toHaveLength(0);
    expect(queryPortal("table[aria-label='Chargen']")).toBeTruthy();
    expect(queryPortal("[data-rolle='kennzahlen']").textContent)
      .toBe("Mindestbestand 20 Stk · Fach A1");
  });

  it("zeigt unter „Buchen“ immer nur EIN Formular, umschaltbar ueber die Buchungsart", async () => {
    await drawerMounten();
    await zuBuchen();

    expect(existsPortal("[data-rolle='zugang-form']")).toBe(true);
    expect(existsPortal("[data-rolle='entnahme-form']")).toBe(false);

    await buchungsart("Entnahme");
    expect(existsPortal("[data-rolle='zugang-form']")).toBe(false);
    expect(existsPortal("[data-rolle='entnahme-form']")).toBe(true);

    await buchungsart("Umlagern");
    expect(existsPortal("[data-rolle='entnahme-form']")).toBe(false);
    expect(queryPortal(".ant-drawer-body").textContent).toContain("keinen zweiten aktiven Ort");
  });

  it("verlinkt den Verlauf ins Journal, gefiltert nach der Artikel-Kennung", async () => {
    await drawerMounten();
    await reiter("Verlauf");

    const link = Array.from(queryPortal(".ant-drawer-body").querySelectorAll<HTMLAnchorElement>("a"))
      .find((a) => a.textContent === "Im Journal anzeigen");
    expect(link?.getAttribute("href")).toBe("/verwaltung/journal?artikel=a1");
  });

  it("serialisiert parallele Mutationen und behaelt den Fehler der spaeteren Aktion", async () => {
    let commitBeenden!: (ergebnis: { ok: true }) => void;
    const laufenderCommit = new Promise<{ ok: true }>((fertig) => {
      commitBeenden = fertig;
    });
    mocks.updateArtikel.mockReturnValueOnce(laufenderCommit);
    mocks.bucheEntnahme.mockResolvedValueOnce({
      ok: false,
      fehler: "Der Bestand reicht für diese Entnahme nicht aus.",
    });

    await drawerMounten();
    await bearbeiten();
    await fillPortal("[aria-label='Mindestbestand']", "37");
    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warteAuf(() => mocks.updateArtikel.mock.calls.length === 1, "laufendes Speichern");

    // Waehrend die Stammdaten noch speichern, wechselt die Bearbeitende zum Buchen.
    await zuBuchen("Entnahme");
    await submitPortalForm("[data-rolle='entnahme-form']");
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mocks.bucheEntnahme).not.toHaveBeenCalled();
    expect(
      queryPortal("[data-rolle='entnahme-form'] button")
        .classList.contains("ant-btn-loading"),
    ).toBe(true);

    await act(async () => {
      commitBeenden({ ok: true });
      await laufenderCommit;
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });
    await warteAuf(() => mocks.bucheEntnahme.mock.calls.length === 1, "nachgezogene Entnahme");

    expect(mocks.bucheEntnahme).toHaveBeenCalledTimes(1);
    await warteAuf(
      () => (queryPortal("[data-rolle='entnahme-form']").textContent ?? "")
        .includes("Der Bestand reicht für diese Entnahme nicht aus."),
      "Fehler am Entnahmeformular",
    );
    expect(
      queryPortal("[data-rolle='entnahme-form'] button")
        .classList.contains("ant-btn-loading"),
    ).toBe(false);
  });
});

/**
 * IDA-235 — STAMMDATEN: LESEN, BEARBEITEN, AUSDRUECKLICH SPEICHERN.
 *
 * Vorher speicherte jedes Feld beim Verlassen, der Mindestbestand nach 400 ms
 * — ein Tippfehler war ohne Rueckweg in der Datenbank. Die Faelle hier halten
 * die Kehrtwende fest: Tippen schreibt nichts, „Abbrechen" verwirft, und
 * „Speichern" schickt genau das, was sich geaendert hat.
 */
describe("ArtikelDrawer: Stammdaten", () => {
  it("zeigt die Stammdaten im Lesemodus als Liste, ohne Eingabefeld", async () => {
    await drawerMounten();
    await reiter("Stammdaten");

    const liste = queryPortal("[data-rolle='stammdaten-liste']");
    expect(liste.textContent).toContain("20 Stk");
    expect(liste.textContent).toContain("A1");
    expect(liste.textContent).toContain("aktiv");
    expect(existsPortal("[data-rolle='stammdaten-form']")).toBe(false);
    expect(existsPortal("[aria-label='Mindestbestand']")).toBe(false);
  });

  it("speichert beim Tippen nichts und schickt auf „Speichern“ nur das Geaenderte", async () => {
    await drawerMounten();
    await bearbeiten();
    vi.useFakeTimers({ shouldAdvanceTime: false });

    await fillPortal("[aria-label='Mindestbestand']", "37");
    await act(async () => { vi.advanceTimersByTime(2_000); });
    expect(mocks.updateArtikel).not.toHaveBeenCalled();

    vi.useFakeTimers({ shouldAdvanceTime: true });
    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warteAuf(() => mocks.updateArtikel.mock.calls.length === 1, "gespeicherter Mindestbestand");
    expect(mocks.updateArtikel).toHaveBeenCalledWith("a1", { mindestbestand: 37 });
    expect(mocks.setArtikelAktiv).not.toHaveBeenCalled();
    await warteAuf(() => existsPortal("[data-rolle='stammdaten-liste']"), "zurueck im Lesemodus");
  });

  it("zeigt die Feldsätze der Action an ihren Feldern (IDA-537)", async () => {
    const satz = "Die Mindestmenge darf höchstens 100.000 sein.";
    mocks.updateArtikel.mockResolvedValueOnce({ ok: false, fehler: satz, feldFehler: { mindestbestand: satz } });
    await drawerMounten();
    await bearbeiten();
    await fillPortal("[aria-label='Mindestbestand']", "999999");
    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warteAuf(
      () => queryPortal("[aria-label='Mindestbestand']").getAttribute("aria-invalid") === "true",
      "markierter Mindestbestand",
    );
    expect(queryPortal("[data-rolle='stammdaten-form'] .ant-form-item-explain-error").textContent).toBe(satz);
  });

  it("zeigt den Feldsatz eines Zugangs am verschachtelten Feld (IDA-537)", async () => {
    mocks.bucheZugang.mockResolvedValueOnce({
      ok: false, fehler: "Diese Nummer gibt es schon.", feldFehler: { "neueCharge.chargenNr": "Diese Nummer gibt es schon." },
    });
    await drawerMounten();
    await zuBuchen();
    await clickElement(queryPortal("[data-rolle='zugang-form'] input[type='checkbox']"));
    await submitPortalForm("[data-rolle='zugang-form']");
    await warteAuf(
      () => queryPortal("[aria-label='Chargennummer']").getAttribute("aria-invalid") === "true",
      "markierte Chargennummer",
    );
  });

  it("verwirft einen Tippfehler mit „Abbrechen“", async () => {
    await drawerMounten();
    await bearbeiten();

    await fillPortal("[aria-label='Mindestbestand']", "200");
    await knopfKlicken("Abbrechen");

    expect(mocks.updateArtikel).not.toHaveBeenCalled();
    expect(queryPortal("[data-rolle='stammdaten-liste']").textContent).toContain("20 Stk");
    await knopfKlicken("Bearbeiten");
    expect(queryPortal<HTMLInputElement>("[aria-label='Mindestbestand']").value).toBe("20");
  });

  it("schreibt bei einem unveraenderten Formular nichts", async () => {
    await drawerMounten();
    await bearbeiten();

    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warteAuf(() => existsPortal("[data-rolle='stammdaten-liste']"), "zurueck im Lesemodus");
    expect(mocks.updateArtikel).not.toHaveBeenCalled();
    expect(mocks.setArtikelAktiv).not.toHaveBeenCalled();
  });

  it("speichert Name getrimmt und Fach in Grossbuchstaben", async () => {
    await drawerMounten();
    await bearbeiten();

    await fillPortal("[aria-label='Name']", "  Kompressen 10x10 ");
    await fillPortal("[aria-label='Fach im Handlager']", "b2");
    await submitPortalForm("[data-rolle='stammdaten-form']");

    await warteAuf(() => mocks.updateArtikel.mock.calls.length === 1, "gespeicherte Felder");
    expect(mocks.updateArtikel).toHaveBeenCalledWith("a1", { name: "Kompressen 10x10", fach: "B2" });
  });

  it("speichert keinen leeren Namen", async () => {
    await drawerMounten();
    await bearbeiten();

    await fillPortal("[aria-label='Name']", "   ");
    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warte();
    await warte();

    expect(mocks.updateArtikel).not.toHaveBeenCalled();
    expect(existsPortal("[data-rolle='stammdaten-form']")).toBe(true);
  });

  it("zeigt einen abgewiesenen Speicherversuch AM Formular und behaelt die Eingabe", async () => {
    mocks.updateArtikel.mockResolvedValueOnce({ ok: false, fehler: "Nicht gespeichert." });
    await drawerMounten();
    await bearbeiten();

    await fillPortal("[aria-label='Mindestbestand']", "37");
    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warteAuf(() => mocks.updateArtikel.mock.calls.length === 1, "Speicherversuch");
    await warteAuf(
      () => (queryPortal("[data-rolle='stammdaten-form']").textContent ?? "").includes("Nicht gespeichert."),
      "Fehler am Formular",
    );

    expect(queryPortal<HTMLInputElement>("[aria-label='Mindestbestand']").value).toBe("37");
    expect(mocks.getDetail).toHaveBeenCalledTimes(1);
  });

  it("schaltet „Aktiv“ erst mit „Speichern“ — ueber die eigene Action", async () => {
    await drawerMounten();
    await bearbeiten();

    await clickPortal("[aria-label='Artikel aktiv']");
    expect(mocks.setArtikelAktiv).not.toHaveBeenCalled();
    await submitPortalForm("[data-rolle='stammdaten-form']");

    await warteAuf(() => mocks.setArtikelAktiv.mock.calls.length === 1, "geschalteter Status");
    expect(mocks.setArtikelAktiv).toHaveBeenCalledWith({ id: "a1", aktiv: false });
    expect(mocks.updateArtikel).not.toHaveBeenCalled();
  });

  /**
   * FALLE 24 — der Fokus folgt dem Moduswechsel, aber nur, wenn er verloren ist.
   * jsdom kennt keine Animation; was hier geprueft wird, ist die REGEL, nicht
   * das Timing der Schublade.
   */
  it("setzt den Fokus nach „Bearbeiten“ ins Namensfeld und nach „Abbrechen“ zurueck", async () => {
    await drawerMounten();
    await bearbeiten();
    expect(document.activeElement).toBe(queryPortal("[aria-label='Name']"));

    await knopfKlicken("Abbrechen");
    expect(document.activeElement?.textContent).toContain("Bearbeiten");
  });

  it("nimmt nach einem langsamen Speichern niemandem den Fokus, der inzwischen weitergeht", async () => {
    let speichernBeenden!: (ergebnis: { ok: true }) => void;
    mocks.updateArtikel.mockReturnValueOnce(new Promise((fertig) => {
      speichernBeenden = fertig;
    }));
    await drawerMounten();
    await bearbeiten();
    await fillPortal("[aria-label='Mindestbestand']", "37");
    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warteAuf(() => mocks.updateArtikel.mock.calls.length === 1, "laufendes Speichern");

    // Die Buchungsformulare sind waehrend des Speicherns gesperrt (`busy`);
    // erreichbar bleibt etwa der Link im Verlauf.
    await reiter("Verlauf");
    const link = Array.from(queryPortal(".ant-drawer-body").querySelectorAll<HTMLAnchorElement>("a"))
      .find((a) => a.textContent === "Im Journal anzeigen")!;
    await act(async () => { link.focus(); });
    expect(document.activeElement).toBe(link);

    await act(async () => { speichernBeenden({ ok: true }); });
    await warteAuf(() => mocks.getDetail.mock.calls.length === 2, "neu geladen");
    await warte();
    expect(document.activeElement).toBe(link);
  });
});

describe("ArtikelDrawer: drei suchbare Auswahlfelder", () => {
  it("rendert genau Fahrzeug-, Charge- und Zielort-Select und filtert jeweils label plus keywords", async () => {
    await drawerMounten();

    // DRK-297 fuegt "Wohin" als drittes hinzu (Charge, Wohin, Ziel-Einheit).
    // Seit IDA-235 steht je Buchungsart nur EIN Formular da: Charge und Wohin
    // am Zugang, Ziel-Einheit an der Entnahme.
    await zuBuchen("Zugang");
    expect(queryPortal("[data-rolle='zugang-form']")
      .querySelectorAll(".ant-select")).toHaveLength(2);
    await buchungsart("Entnahme");
    expect(queryPortal("[data-rolle='entnahme-form']")
      .querySelectorAll(".ant-select")).toHaveLength(1);
    expect(optionTrifft("UE-RK", { label: "RTW 1", keywords: "UE-RK 1234" })).toBe(true);
    expect(optionTrifft("ZZZ", { label: "Charge 12/26", keywords: "ZZZ-ALT" })).toBe(true);
    expect(optionTrifft("MTW", { label: "RTW 1", keywords: "UE-RK 1234" })).toBe(false);
  });

  /**
   * DRK-309 — DIE ART STEHT IN DEN SUCHWORTEN DER ZIELWAHL.
   *
   * ⚠️ UEBER DAS ECHTE FELD, nicht ueber selbstgebaute `keywords`. Dass
   * `zielFilter` Suchworte beachtet, sagt der Fall darueber; dass die
   * Schublade die Art auch WIRKLICH hineinschreibt, sagt er nicht — und genau
   * diese Luecke war ein Reviewbefund an der Geschwisterstelle
   * (`checks/ChecksFilter.tsx`): ein Kommentar versprach die Suche, waehrend
   * `keywords` allein aus `kennung` entstand. Die Tasche der Fixture traegt
   * weder das Wort im Namen noch eine Kennung.
   */
  it("findet eine Tasche ueber ihre ART, nicht nur ueber Name und Kennung", async () => {
    await drawerMounten();
    await zuBuchen("Entnahme");

    const ziel = queryPortal<HTMLInputElement>("[aria-label='Ziel-Einheit']");
    await act(async () => {
      ziel.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    await warte();

    const setter = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(ziel), "value")?.set;
    if (!setter) throw new Error("Kein value-Setter am Zielfeld");
    await act(async () => {
      setter.call(ziel, "tasche");
      ziel.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await warte();

    const optionen = Array.from(
      document.body.querySelectorAll<HTMLElement>(".ant-select-item-option"),
    ).map((option) => option.textContent);
    /*
     * ⚠️ DIE ART STEHT AUCH IM LABEL (DRK-309, Reviewrunde 4), nicht nur in
     * den Suchworten. `lagerorte.name` trägt keinen Eindeutigkeitsschlüssel:
     * ein Fahrzeug und eine Tasche dürfen gleich heißen, und eine Liste aus
     * bloßen Namen könnte sie dann nicht auseinanderhalten. Die Zusicherung
     * hält deshalb BEIDES fest — dass „tasche" trifft (die Suchworte) und
     * dass die Zeile es zeigt (das Label).
     */
    expect(optionen).toEqual(["Rucksack Betreuung · Tasche"]);
  });

  it("bewahrt NEUE_CHARGE plus die serverseitige FEFO-Reihenfolge und blendet Neufelder bei Bestandscharge aus", async () => {
    await drawerMounten();
    await zuBuchen();
    expect(existsPortal("[aria-label='Chargennummer']")).toBe(true);
    expect(existsPortal("[aria-label='Verfallsmonat']")).toBe(true);

    const chargeInput = queryPortal<HTMLInputElement>("[aria-label='Charge']");
    if (!chargeInput.closest(".ant-select")) throw new Error("Charge-Select fehlt");
    await act(async () => {
      chargeInput.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    await warte();

    const optionen = Array.from(document.body.querySelectorAll<HTMLElement>(".ant-select-item-option"))
      .map((element) => element.textContent ?? "");
    expect(optionen).toEqual([
      "+ Neue Charge",
      "ZZZ-ALT · 12/26 · Rest gesamt 4",
      "AAA-NEU · 03/27 · Rest gesamt 3",
    ]);

    const bestand = Array.from(document.body.querySelectorAll<HTMLElement>(".ant-select-item-option"))
      .find((element) => (element.textContent ?? "").includes("ZZZ-ALT"));
    if (!bestand) throw new Error("Bestandscharge fehlt");
    await clickElement(bestand);
    await warte();
    expect(existsPortal("[aria-label='Chargennummer']")).toBe(false);
    expect(existsPortal("[aria-label='Verfallsmonat']")).toBe(false);
  });
});


/**
 * DRK-294. Die Kategorie DARF leer werden — und leer heisst `null`, nie ein
 * Leerstring. Seit IDA-235 gespeichert ueber „Speichern", nicht beim Verlassen.
 */
describe("ArtikelDrawer: Kategorie", () => {
  it("zeigt die gespeicherte Kategorie, speichert eine getrimmte Aenderung und leert auf null", async () => {
    mocks.getDetail.mockResolvedValue({
      ok: true, wert: { ...DETAIL, artikel: { ...DETAIL.artikel, kategorie: "Hygiene" } },
    });
    await mount(
      <ArtikelDrawer
        id="a1" onSchliessen={() => {}} fahrzeuge={FAHRZEUGE} kategorien={["Hygiene", "Technik"]}
      />,
    );
    await warteAuf(
      () => (document.body.textContent ?? "").includes("Kompressen steril"),
      "geladener Artikel",
    );
    await bearbeiten();
    expect(queryPortal<HTMLInputElement>("[aria-label='Kategorie']").value).toBe("Hygiene");

    await fillPortal("[aria-label='Kategorie']", "  Technik ");
    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warteAuf(() => mocks.updateArtikel.mock.calls.length === 1, "gespeicherte Aenderung");
    expect(mocks.updateArtikel).toHaveBeenCalledWith("a1", { kategorie: "Technik" });

    await warteAuf(() => existsPortal("[data-rolle='stammdaten-liste']"), "Lesemodus");
    await knopfKlicken("Bearbeiten");
    await fillPortal("[aria-label='Kategorie']", "   ");
    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warteAuf(() => mocks.updateArtikel.mock.calls.length === 2, "geleerte Kategorie");
    expect(mocks.updateArtikel).toHaveBeenLastCalledWith("a1", { kategorie: null });
  });
});

/*
 * IDA-378: die Uhr steht auf 2027-01-15, „ZZZ-ALT" (12/2026) ist also
 * abgelaufen und loeste die Rueckfrage aus. Die Faelle hier buchen deshalb auf
 * „AAA-NEU"; die Rueckfrage hat ihren eigenen Block unten.
 */
describe("ArtikelDrawer: Zugang mit exklusiver Charge", () => {
  it("deaktiviert die Zugangsform waehrend einer laufenden Buchung und gibt sie danach wieder frei", async () => {
    let zugangBeenden!: (ergebnis: { ok: true }) => void;
    const laufenderZugang = new Promise<{ ok: true }>((fertig) => {
      zugangBeenden = fertig;
    });
    mocks.bucheZugang.mockReturnValueOnce(laufenderZugang);

    await drawerMounten();
    await zuBuchen();
    await selectOption("Charge", "AAA-NEU");
    await fillPortal("[aria-label='Zugangsmenge']", "5");
    await submitPortalForm("[data-rolle='zugang-form']");
    await warteAuf(() => mocks.bucheZugang.mock.calls.length === 1, "laufender Zugang");

    expect(queryPortal<HTMLInputElement>("[aria-label='Zugangsmenge']").disabled)
      .toBe(true);
    expect(queryPortal<HTMLInputElement>("[aria-label='Charge']").disabled)
      .toBe(true);

    await act(async () => {
      zugangBeenden({ ok: true });
      await laufenderZugang;
    });
    await warteAuf(
      () => !queryPortal<HTMLInputElement>("[aria-label='Zugangsmenge']").disabled,
      "wieder freigegebene Zugangsform",
    );

    expect(queryPortal<HTMLInputElement>("[aria-label='Zugangsmenge']").value)
      .toBe("1");
  });

  it("sendet bei einer Bestandscharge nur chargeId und laedt den sichtbaren Bestand neu", async () => {
    mocks.getDetail
      .mockResolvedValueOnce({ ok: true, wert: DETAIL })
      .mockResolvedValueOnce({ ok: true, wert: DETAIL_NACH_ZUGANG });
    await drawerMounten();
    await zuBuchen();
    await selectOption("Charge", "AAA-NEU");
    await fillPortal("[aria-label='Zugangsmenge']", "5");

    await submitPortalForm("[data-rolle='zugang-form']");
    await warteAuf(
      () => (queryPortal(".ant-drawer-body").textContent ?? "").includes("Bestand 12 Stk"),
      "neu geladener Bestand",
    );

    expect(mocks.bucheZugang).toHaveBeenCalledWith({
      artikelId: "a1",
      menge: 5,
      chargeId: "c-fefo-2",
      // Einzige Auswahl (nur die Wurzel) -> vorbelegt, s. DETAIL.zielOrte oben.
      zielLagerortId: HANDLAGER_ID,
    });
  });

  it("bindet den DatePicker an Form und sendet bei NEUE_CHARGE nur neueCharge mit YYYY-MM", async () => {
    await drawerMounten();
    await zuBuchen();
    await fillPortal("[aria-label='Zugangsmenge']", "4");
    await fillPortal("[aria-label='Chargennummer']", "NEU-42");
    await waehleVerfallsmonat("2027-03");
    // IDA-378: angezeigt wird MM/JJJJ, gesendet weiter YYYY-MM.
    expect(queryPortal<HTMLInputElement>("[aria-label='Verfallsmonat']").value)
      .toBe("03/2027");

    await submitPortalForm("[data-rolle='zugang-form']");
    await warte();

    expect(mocks.bucheZugang).toHaveBeenCalledWith({
      artikelId: "a1",
      menge: 4,
      neueCharge: { chargenNr: "NEU-42", verfall: "2027-03" },
      zielLagerortId: HANDLAGER_ID,
    });
  });

  /**
   * DRK-297 — sobald es einen Schrank gibt, ist die Wurzel keine geratene
   * Vorbelegung mehr: das Feld bleibt LEER, bis jemand waehlt.
   */
  it("bietet bei mehreren Zielen keine Vorbelegung und sendet den gewaehlten Schrank", async () => {
    mocks.getDetail.mockResolvedValue({
      ok: true,
      wert: {
        ...DETAIL,
        zielOrte: [
          { id: HANDLAGER_ID, name: "Handlager (ohne Schrank)", zugangshinweis: null },
          { id: "schrank-1", name: "Schrank 1", zugangshinweis: null },
        ],
      },
    });
    await drawerMounten();
    await zuBuchen();
    expect(queryPortal<HTMLInputElement>("[aria-label='Wohin']").value).toBe("");

    await selectOption("Charge", "AAA-NEU");
    await selectOption("Wohin", "Schrank 1");
    await fillPortal("[aria-label='Zugangsmenge']", "3");

    await submitPortalForm("[data-rolle='zugang-form']");
    await warte();

    expect(mocks.bucheZugang).toHaveBeenCalledWith({
      artikelId: "a1",
      menge: 3,
      chargeId: "c-fefo-2",
      zielLagerortId: "schrank-1",
    });
  });

  it("zeigt erwartete Actionfehler unveraendert und laedt nach dem Fehlschlag nicht neu", async () => {
    mocks.bucheZugang.mockResolvedValueOnce({
      ok: false,
      fehler: "Die gewählte Charge ist nicht mehr verfügbar.",
    });
    await drawerMounten();
    await zuBuchen();
    await selectOption("Charge", "AAA-NEU");
    await fillPortal("[aria-label='Zugangsmenge']", "2");

    await submitPortalForm("[data-rolle='zugang-form']");
    await warte();

    expect(queryPortal(".ant-drawer-body").textContent)
      .toContain("Die gewählte Charge ist nicht mehr verfügbar.");
    expect(mocks.getDetail).toHaveBeenCalledTimes(1);
  });
});

/** Tippt in das Monatsfeld und verlaesst es — wie jemand, der weitertabbt. */
async function tippeVerfallsmonat(text: string): Promise<void> {
  const feld = queryPortal<HTMLInputElement>("[aria-label='Verfallsmonat']");
  await act(async () => {
    feld.focus();
  });
  await fillPortal("[aria-label='Verfallsmonat']", text);
  await act(async () => {
    feld.blur();
  });
  await warte();
  await warte();
}

function drawerText(): string {
  return queryPortal(".ant-drawer-body").textContent ?? "";
}

/**
 * IDA-378 — WARENEINGANG OHNE CHARGE, DAS MONATSFELD UND DIE RUECKFRAGE.
 * Die Uhr steht auf 2027-01-15 (`beforeEach` oben).
 */
describe("ArtikelDrawer: Wareneingang (IDA-378)", () => {
  it("bucht ohne Chargennummer und „ohne Verfall“", async () => {
    await drawerMounten();
    await zuBuchen();
    await clickElement(
      Array.from(document.body.querySelectorAll<HTMLElement>("label"))
        .find((label) => label.textContent === "ohne Verfall")!,
    );
    await warte();
    expect(queryPortal<HTMLInputElement>("[aria-label='Verfallsmonat']").disabled).toBe(true);

    await submitPortalForm("[data-rolle='zugang-form']");
    await warteAuf(() => mocks.bucheZugang.mock.calls.length === 1, "Zugang");
    expect(mocks.bucheZugang).toHaveBeenCalledWith({
      artikelId: "a1",
      menge: 1,
      neueCharge: { chargenNr: "", verfall: "2099-12" },
      zielLagerortId: HANDLAGER_ID,
    });
  });

  it("zeigt das Pflichtzeichen am Verfallsmonat, nicht an der Chargennummer", async () => {
    await drawerMounten();
    await zuBuchen();
    const pflicht = Array.from(
      queryPortal("[data-rolle='zugang-form']")
        .querySelectorAll<HTMLElement>(".ant-form-item-required"),
    ).map((label) => label.textContent);
    expect(pflicht).toContain("Verfallsmonat");
    expect(pflicht).not.toContain("Chargennummer");
  });

  it.each([["01/2028"], ["1/2028"], ["01.2028"], ["2028-01"]])(
    "nimmt getipptes „%s“ als Januar 2028 an",
    async (text) => {
      await drawerMounten();
      await zuBuchen();
      await tippeVerfallsmonat(text);
      expect(queryPortal<HTMLInputElement>("[aria-label='Verfallsmonat']").value)
        .toBe("01/2028");

      await submitPortalForm("[data-rolle='zugang-form']");
      await warteAuf(() => mocks.bucheZugang.mock.calls.length === 1, "Zugang");
      expect(mocks.bucheZugang.mock.calls[0]![0]).toMatchObject({
        neueCharge: { chargenNr: "", verfall: "2028-01" },
      });
    },
  );

  it("verwirft keinen Nicht-Monat still, sondern meldet ihn am Feld", async () => {
    await drawerMounten();
    await zuBuchen();
    await tippeVerfallsmonat("13/2028");
    await warteAuf(() => drawerText().includes("„13/2028“ ist kein Monat."), "Feldmeldung");
    expect(queryPortal<HTMLInputElement>("[aria-label='Verfallsmonat']").value).toBe("13/2028");

    await submitPortalForm("[data-rolle='zugang-form']");
    await warte();
    expect(mocks.bucheZugang).not.toHaveBeenCalled();
  });

  it("meldet leere Pflichtfelder mit eigenem Satz — keiner siezt", async () => {
    await drawerMounten();
    await zuBuchen();
    await fillPortal("[aria-label='Zugangsmenge']", "");
    await submitPortalForm("[data-rolle='zugang-form']");
    // antd rendert die Meldungen der Felder nicht im selben Takt: auf beide warten.
    await warteAuf(
      () => drawerText().includes("Bitte eine Menge eingeben.")
        && drawerText().includes("Bitte einen Verfallsmonat auswählen."),
      "Meldungen für Menge und Verfallsmonat",
    );
    expect(drawerText()).not.toMatch(/\bSie\b/);
    expect(mocks.bucheZugang).not.toHaveBeenCalled();
  });

  it("fragt bei einer abgelaufenen Bestandscharge nach und bucht erst nach „Trotzdem buchen“", async () => {
    await drawerMounten();
    await zuBuchen();
    await selectOption("Charge", "ZZZ-ALT");
    await submitPortalForm("[data-rolle='zugang-form']");
    await warteAuf(
      () => (document.body.textContent ?? "")
        .includes("Verfall 12/2026 ist abgelaufen. Trotzdem buchen?"),
      "Rueckfrage",
    );
    expect(mocks.bucheZugang).not.toHaveBeenCalled();

    const knopf = Array.from(document.body.querySelectorAll<HTMLButtonElement>(".ant-popconfirm button"))
      .find((element) => (element.textContent ?? "").trim() === "Trotzdem buchen");
    await clickElement(knopf!);
    await warteAuf(() => mocks.bucheZugang.mock.calls.length === 1, "bestaetigter Zugang");
    expect(mocks.bucheZugang).toHaveBeenCalledWith({
      artikelId: "a1",
      menge: 1,
      chargeId: "c-fefo-1",
      zielLagerortId: HANDLAGER_ID,
      abgelaufenBestaetigt: true,
    });
  });

  it("bucht nach „Abbrechen“ nichts", async () => {
    await drawerMounten();
    await zuBuchen();
    await tippeVerfallsmonat("01/2020");
    await submitPortalForm("[data-rolle='zugang-form']");
    await warteAuf(
      () => (document.body.textContent ?? "")
        .includes("Verfall 01/2020 ist abgelaufen. Trotzdem buchen?"),
      "Rueckfrage",
    );
    const knopf = Array.from(document.body.querySelectorAll<HTMLButtonElement>(".ant-popconfirm button"))
      .find((element) => (element.textContent ?? "").trim() === "Abbrechen");
    await clickElement(knopf!);
    await warte();
    expect(mocks.bucheZugang).not.toHaveBeenCalled();
  });

  it("oeffnet mit `startReiter` direkt auf dem Wareneingang", async () => {
    await mount(
      <ArtikelDrawer id="a1" onSchliessen={() => {}} fahrzeuge={FAHRZEUGE} startReiter="buchen" />,
    );
    await warteAuf(() => existsPortal("[data-rolle='zugang-form']"), "Zugangsformular");
  });
});

describe("ArtikelDrawer: Entnahme und Fahrzeugziel", () => {
  it("deaktiviert die Entnahmeform waehrend einer laufenden Buchung und gibt sie danach wieder frei", async () => {
    let entnahmeBeenden!: (ergebnis: { ok: true; wert: { gebucht: number } }) => void;
    const laufendeEntnahme = new Promise<{ ok: true; wert: { gebucht: number } }>((fertig) => {
      entnahmeBeenden = fertig;
    });
    mocks.bucheEntnahme.mockReturnValueOnce(laufendeEntnahme);

    await drawerMounten();
    await zuBuchen("Entnahme");
    await submitPortalForm("[data-rolle='entnahme-form']");
    await warteAuf(() => mocks.bucheEntnahme.mock.calls.length === 1, "laufende Entnahme");

    expect(queryPortal<HTMLInputElement>("[aria-label='Entnahmemenge']").disabled)
      .toBe(true);
    expect(queryPortal<HTMLInputElement>("[aria-label='Ziel-Einheit']").disabled)
      .toBe(true);
    expect(queryPortal<HTMLTextAreaElement>("[aria-label='Entnahmekommentar']").disabled)
      .toBe(true);

    await act(async () => {
      entnahmeBeenden({ ok: true, wert: { gebucht: 1 } });
      await laufendeEntnahme;
    });
    await warteAuf(
      () => !queryPortal<HTMLInputElement>("[aria-label='Entnahmemenge']").disabled,
      "wieder freigegebene Entnahmeform",
    );

    expect(queryPortal<HTMLInputElement>("[aria-label='Entnahmemenge']").value)
      .toBe("1");
  });

  it("sendet das ausgewaehlte Fahrzeug mit Menge und Kommentar", async () => {
    await drawerMounten();
    await zuBuchen("Entnahme");
    await selectOption("Ziel-Einheit", "RTW 1");
    await fillPortal("[aria-label='Entnahmemenge']", "2");
    await fillPortal("[aria-label='Entnahmekommentar']", "Nachfüllung RTW");

    await submitPortalForm("[data-rolle='entnahme-form']");
    await warte();

    expect(mocks.bucheEntnahme).toHaveBeenCalledWith({
      artikelId: "a1",
      menge: 2,
      zielLagerortId: "f1",
      kommentar: "Nachfüllung RTW",
    });
  });

  it("verbirgt unerwartete Runtime-Texte hinter einem festen deutschen Fallback", async () => {
    mocks.bucheEntnahme.mockRejectedValueOnce(new Error("SQLITE intern und geheim"));
    await drawerMounten();
    await zuBuchen("Entnahme");
    await fillPortal("[aria-label='Entnahmemenge']", "1");

    await submitPortalForm("[data-rolle='entnahme-form']");
    await warte();

    const text = queryPortal(".ant-drawer-body").textContent ?? "";
    expect(text).toContain("Die Entnahme konnte nicht gebucht werden. Versuch es bitte noch einmal.");
    expect(text).not.toContain("SQLITE intern und geheim");
    expect(mocks.getDetail).toHaveBeenCalledTimes(1);
  });
});

/**
 * DER DEAKTIVIERTE ARTIKEL — DRK-380.
 *
 * ⚠️ NUR DER ZUGANG WIRD GESPERRT, und die GEGENPROBE gehoert dazu. Eine Datei,
 * die allein das gesperrte Zugangsformular zusichert, waere auch dann gruen,
 * wenn jemand spaeter die ganze Spalte sperrte — und damit den Restbestand
 * eines Artikels einfroere, der genau deshalb deaktiviert wurde, weil er
 * Historie hat (`kannDeaktivieren`). Die Richtung ist die Aussage: heraus ja,
 * hinein nein.
 *
 * ⚠️ GEPRUEFT WIRD AN DEN FELDERN, NICHT AM `Form`-Knoten. antds `disabled`
 * reicht ueber den DisabledContext an die Kinder durch; ein Attribut am
 * Formular selbst gibt es nicht, und eine Zusicherung darauf waere still
 * gruen — sie fragte etwas, das nie gesetzt ist.
 */
describe("ArtikelDrawer: ein deaktivierter Artikel nimmt keinen Zugang mehr an", () => {
  const DETAIL_INAKTIV = { ...DETAIL, artikel: { ...DETAIL.artikel, aktiv: false } };

  it("sperrt die Zugangsform", async () => {
    mocks.getDetail.mockResolvedValue({ ok: true, wert: DETAIL_INAKTIV });
    await drawerMounten();
    await zuBuchen("Zugang");

    expect(queryPortal<HTMLInputElement>("[aria-label='Zugangsmenge']").disabled).toBe(true);
    expect(queryPortal<HTMLInputElement>("[aria-label='Charge']").disabled).toBe(true);
  });

  it("laesst Entnahme und Umlagerung offen — der Restbestand bleibt abbuchbar", async () => {
    mocks.getDetail.mockResolvedValue({ ok: true, wert: DETAIL_INAKTIV });
    await drawerMounten();
    // Ohne Wahl steht „Buchen“ hier auf der Entnahme (IDA-235): der Zugang
    // ist gesperrt, der Restbestand ist der naheliegende Handgriff.
    await zuBuchen();
    expect(existsPortal("[data-rolle='zugang-form']")).toBe(false);

    expect(queryPortal<HTMLInputElement>("[aria-label='Entnahmemenge']").disabled).toBe(false);
  });

  it("nennt die Folge, nicht nur die Lage — sonst erklaert nichts das gesperrte Feld", async () => {
    mocks.getDetail.mockResolvedValue({ ok: true, wert: DETAIL_INAKTIV });
    await drawerMounten();

    const text = queryPortal(".ant-drawer-body").textContent ?? "";
    expect(text).toContain("deaktiviert");
    expect(text).toContain("kein Material mehr zu");
    expect(text).toContain("Entnahme und Umlagerung");
  });

  it("laesst die Zugangsform auf einem AKTIVEN Artikel offen", async () => {
    await drawerMounten();
    await zuBuchen();
    expect(queryPortal<HTMLInputElement>("[aria-label='Zugangsmenge']").disabled).toBe(false);
  });
});

describe("ArtikelDrawer: Loeschen und Deaktivieren", () => {
  it("zeigt einen Actionfehler beim Loeschen unveraendert im Drawer", async () => {
    mocks.loescheElement.mockResolvedValueOnce({
      ok: false,
      fehler: "Der Artikel ist inzwischen mit einer Buchung verknüpft.",
    });
    await drawerMounten();
    await bearbeiten();

    const loeschButton = Array.from(
      queryPortal(".ant-drawer-body").querySelectorAll<HTMLButtonElement>("button"),
    ).find((button) => button.textContent?.includes("Artikel löschen"));
    if (!loeschButton) throw new Error("Artikel-loeschen-Button fehlt");
    await clickElement(loeschButton);
    await warteAuf(
      () => existsPortal("[aria-label='Namen zur Bestätigung eingeben']"),
      "geoeffneter Loeschdialog",
    );
    await fillPortal(
      "[aria-label='Namen zur Bestätigung eingeben']",
      DETAIL.artikel.name,
    );
    await clickElement(queryPortal("[data-rolle='loeschen']"));
    await warte();

    expect(mocks.loescheElement).toHaveBeenCalledWith("artikel", "a1");
    expect(queryPortal(".ant-drawer-body").textContent)
      .toContain("Der Artikel ist inzwischen mit einer Buchung verknüpft.");
  });
});

describe("ArtikelDrawer: Chargen und begrenzte Historie", () => {
  it("zeigt die Chargen in FEFO-Reihenfolge mit Plakette, Rest und Status", async () => {
    await drawerMounten();
    const zeilen = Array.from(
      queryPortal("table[aria-label='Chargen']")
        .querySelectorAll<HTMLElement>("tbody tr[data-row-key]"),
    ).map((zeile) => zeile.textContent ?? "");

    expect(zeilen[0]).toContain("ZZZ-ALT");
    expect(zeilen[0]).toContain("4");
    expect(zeilen[0]).toContain("fällig 12/26");
    expect(zeilen[1]).toContain("AAA-NEU");
    expect(queryPortal("table[aria-label='Chargen'] svg[role='img']")).toBeTruthy();
  });

  /**
   * ⚠️ DER BEWEIS, DASS DIE REST-SPALTE UEBER DIE ZAHL SORTIERT.
   * Gezeigt wird „4 Stk"; als Zeichenkette stuende „3 Stk" vor „4 Stk" — hier
   * zufaellig richtig, bei zweistelligen Mengen nicht mehr. Ohne Klick bleibt
   * die FEFO-Reihenfolge des Servers stehen.
   */
  it("hält FEFO und sortiert den Rest auf Klick über die Zahl", async () => {
    await drawerMounten();
    const chargen = queryPortal("table[aria-label='Chargen']");
    const schluessel = () => Array.from(
      chargen.querySelectorAll("tbody tr[data-row-key]"),
      (zeile) => zeile.getAttribute("data-row-key"),
    );
    expect(schluessel()).toEqual(["c-fefo-1", "c-fefo-2"]);

    const kopf = Array.from(chargen.querySelectorAll<HTMLElement>("thead th"))
      .find((th) => (th.textContent ?? "").includes("Rest"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-column-sorters")!);
    expect(schluessel()).toEqual(["c-fefo-2", "c-fefo-1"]);
  });

  it("zeigt den festen Begrenzungshinweis nur wenn mehrVorhanden wahr ist", async () => {
    await drawerMounten();
    await reiter("Verlauf");
    expect(queryPortal("table[aria-label='Buchungshistorie des Artikels']"))
      .toBeTruthy();
    expect(queryPortal(".ant-drawer-body").textContent)
      .toContain("Es werden nur die neuesten Buchungen angezeigt.");

    await unmount();
    mocks.getDetail.mockResolvedValueOnce({
      ok: true,
      wert: { ...DETAIL, mehrVorhanden: false },
    });
    await drawerMounten();
    await reiter("Verlauf");
    expect(queryPortal(".ant-drawer-body").textContent)
      .not.toContain("Es werden nur die neuesten Buchungen angezeigt.");
  });
});

/**
 * DRK-297, Aufgabe 11, Schritt 6 — `detail.chargen` enthaelt ab jetzt auch
 * Chargen, die NUR im Fahrzeug liegen. Die Ablauf-Plakette am Artikel bleibt
 * trotzdem auf den Handlager-Bereich gescopet: der Mindestbestand, die
 * Verfallsliste und die Kacheln beziehen sich auf ihn, und Fahrzeug-Chargen
 * werden ueber den naechsten Fahrzeug-Check bereinigt (§5.2.1).
 */
describe("ArtikelDrawer: Ablauf-Plakette am Artikel (DRK-297, Aufgabe 11)", () => {
  it("zeigt die Plakette weiterhin fuer eine faellige Charge mit Handlager-Rest", async () => {
    await drawerMounten();
    expect(queryPortal(".ant-drawer-body").textContent).toContain("Charge fällig 12/26");
  });

  it("die Ablauf-Plakette springt nicht auf reinen Fahrzeugbestand an", async () => {
    // CHARGE_NUR_RTW ist abgelaufen und liegt ausschliesslich im RTW.
    mocks.getDetail.mockResolvedValue({
      ok: true,
      wert: {
        ...DETAIL,
        chargen: [
          {
            id: "c-nur-rtw",
            chargenNr: "NUR-RTW",
            verfall: "2026-01",
            rest: 0,
            restGesamt: 5,
            orte: [{ id: "f1", name: "RTW 1", menge: 5, zugangshinweis: null }],
            ampel: "rot" as const,
            text: "abgelaufen",
          },
        ],
      },
    });

    await drawerMounten();

    expect(queryPortal(".ant-drawer-body").textContent).not.toContain("Charge abgelaufen");
  });
});

describe("monatAusPicker: die directive-freie Dayjs-Grenze", () => {
  it("liefert YYYY-MM und fuer null undefined", async () => {
    const { monatAusPicker } = await import("./monat");
    const dayjs = (await import("dayjs")).default;

    expect(monatAusPicker(dayjs("2027-03-15"))).toBe("2027-03");
    expect(monatAusPicker(null)).toBeUndefined();
  });
});

/**
 * DRK-338 — DAS UMLAGERN IM HANDLAGER.
 *
 * Was diese Faelle tragen:
 *
 *   - „Von" fuehrt NUR die Orte des Handlagers, an denen die GEWAEHLTE Charge
 *     wirklich liegt. Der Traeger ist eine Charge, die in Schrank 1 UND im
 *     RTW liegt: das Fahrzeug darf dort nicht auftauchen (es waere ein Ziel,
 *     das der Server danach ablehnen MUSS), und ein Schrank ohne Bestand
 *     dieser Charge ebenso wenig.
 *   - Der Chargenwechsel SETZT die Quelle zurueck. Ohne das bliebe ein
 *     Schrank stehen, an dem die neue Charge gar nicht liegt.
 *   - Die Nutzlast traegt Charge, Quelle, Ziel und Menge — und zwar genau die
 *     gewaehlten.
 *   - Der Fehlersatz der Action steht AM Formular, nicht 900px darueber
 *     (dieselbe Zusage wie fuer Zugang und Entnahme).
 *   - Bei nur EINEM Ort im Handlager gibt es kein Formular, sondern einen
 *     Satz, der sagt warum.
 */
describe("ArtikelDrawer: Umlagern im Handlager (DRK-338)", () => {
  const DETAIL_MIT_SCHRAENKEN = {
    ...DETAIL,
    chargen: [
      {
        ...DETAIL.chargen[0],
        restGesamt: 11,
        // DIESELBE Charge an drei Orten — zwei davon im Handlager, einer ein
        // Fahrzeug. Genau daran haengt der Filter.
        orte: [
          { id: "schrank-1", name: "Schrank 1", menge: 4, zugangshinweis: null },
          { id: "schrank-gf", name: "GF-Schrank", menge: 2, zugangshinweis: "LvD anrufen" },
          { id: "f1", name: "RTW 1", menge: 5, zugangshinweis: null },
        ],
      },
      {
        ...DETAIL.chargen[1],
        restGesamt: 3,
        orte: [{ id: "schrank-gf", name: "GF-Schrank", menge: 3, zugangshinweis: null }],
      },
    ],
    zielOrte: [
      { id: HANDLAGER_ID, name: "Handlager (ohne Schrank)", zugangshinweis: null },
      { id: "schrank-1", name: "Schrank 1", zugangshinweis: null },
      { id: "schrank-gf", name: "GF-Schrank", zugangshinweis: "LvD anrufen" },
    ],
    handlagerOrtIds: [HANDLAGER_ID, "schrank-1", "schrank-gf"],
  };

  async function mitSchraenken(): Promise<void> {
    mocks.getDetail.mockResolvedValue({ ok: true, wert: DETAIL_MIT_SCHRAENKEN });
    await drawerMounten();
    await zuBuchen("Umlagern");
  }

  /**
   * ⚠️ GESUCHT WIRD IN DER SICHTBAREN LISTE, nicht im ganzen Body.
   *
   * Zwei Fallen liegen hier dicht beieinander, und beide machen den Test
   * GRUEN, ohne zu pruefen, was er behauptet:
   *
   * 1. antd laesst ein einmal geoeffnetes Auswahlfeld samt Liste im DOM
   *    stehen und markiert sie nur mit `ant-select-dropdown-hidden`. Ein
   *    Suchlauf ueber `document.body` trifft deshalb auch die Optionen der
   *    zuvor geoeffneten Felder — und die Zugangsform fuehrt unter „Wohin"
   *    dieselben Ortsnamen.
   * 2. `aria-controls` zeigt NICHT auf die sichtbare Liste, sondern auf die
   *    versteckte Hilfsliste von rc-select, die die ROHEN WERTE traegt
   *    (gemessen: `schrank-gf` statt „GF-Schrank · 3 Stk"). Ein Greifer
   *    darauf findet die Beschriftungen nie.
   *
   * Es kann immer nur EIN Feld offen sein — das Oeffnen des naechsten
   * schliesst das vorige. Die sichtbare Liste ist damit eindeutig.
   */
  function offeneListe(): HTMLElement {
    const listen = document.body
      .querySelectorAll<HTMLElement>(".ant-select-dropdown:not(.ant-select-dropdown-hidden)");
    if (listen.length !== 1) {
      throw new Error(`Genau eine offene Auswahlliste erwartet, ${listen.length} gefunden`);
    }
    return listen[0]!;
  }

  /**
   * ⚠️ AUF DIE LISTE WIRD GEWARTET, nicht auf einen festen Takt. antd baut das
   * Aufklappfenster beim ERSTEN Oeffnen und laesst es danach stehen; der erste
   * Griff braucht deshalb einen Durchlauf mehr als jeder spaetere. Ein fester
   * `warte()` ist mal genug und mal nicht — und der Ausfall traefe immer den
   * Test, der als erster ein Feld anfasst.
   */
  async function oeffne(ariaLabel: string): Promise<void> {
    const input = queryPortal<HTMLInputElement>(`[aria-label='${ariaLabel}']`);
    if (input.disabled) throw new Error(`Auswahlfeld ist gesperrt: ${ariaLabel}`);
    // ⚠️ EIN ZWEITES `mousedown` SCHLIESST WIEDER. `optionenVon` und `waehle`
    // oeffnen beide; nacheinander auf DEMSELBEN Feld gerufen klappte das
    // zweite die Liste zu, und der Test wartete danach auf etwas, das er
    // gerade selbst weggeklickt hat. `aria-expanded` sagt, ob schon offen ist.
    if (input.getAttribute("aria-expanded") !== "true") {
      await act(async () => {
        input.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      });
    }
    await warteAuf(
      () => document.body
        .querySelectorAll(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").length === 1,
      `offene Auswahlliste an ${ariaLabel}`,
    );
  }

  /** Die Beschriftungen der Optionen GENAU dieses Auswahlfelds. */
  async function optionenVon(ariaLabel: string): Promise<string[]> {
    await oeffne(ariaLabel);
    return Array.from(offeneListe().querySelectorAll<HTMLElement>(".ant-select-item-option"))
      .map((element) => element.textContent ?? "");
  }

  /**
   * Was in einem Auswahlfeld GEWAEHLT dasteht — leer, wenn nichts gewaehlt ist.
   *
   * ⚠️ Es gibt keinen Weg an die Form-Instanz der Insel; geprueft wird also
   * das, was auch die Bedienende sieht. Das ist hier sogar die schaerfere
   * Probe: ein stehengebliebener Wert ohne passende Option zeigt antd als
   * NACKTE KENNUNG an, und genau das soll nicht passieren.
   */
  function auswahlText(ariaLabel: string): string {
    const feld = queryPortal<HTMLInputElement>(`[aria-label='${ariaLabel}']`).closest(".ant-select");
    // ⚠️ `.ant-select-content-has-value` UND NICHT `.ant-select-selection-item`.
    // antd 6 rendert die gewaehlte Beschriftung in `.ant-select-content` und
    // setzt die zweite Klasse nur, wenn wirklich etwas gewaehlt ist; der aus
    // aelteren Fassungen bekannte Greifer findet HIER GAR NICHTS — und ein
    // Test, der auf „leer" zusichert, waere damit gruen, ohne je etwas
    // gemessen zu haben. Gemessen am offenen Drawer, nicht vermutet.
    return feld?.querySelector(".ant-select-content-has-value")?.textContent ?? "";
  }

  /** Wie `selectOption`, aber auf die sichtbare Liste eingegrenzt. */
  async function waehle(ariaLabel: string, text: string): Promise<void> {
    await oeffne(ariaLabel);
    const option = Array
      .from(offeneListe().querySelectorAll<HTMLElement>(".ant-select-item-option"))
      .find((element) => (element.textContent ?? "").includes(text));
    if (!option) throw new Error(`Option nicht gefunden an ${ariaLabel}: ${text}`);
    await clickElement(option);
    await warte();
  }

  it("sagt bei nur einem Ort im Handlager, warum es nichts zu tun gibt", async () => {
    await drawerMounten();
    await zuBuchen("Umlagern");
    expect(existsPortal("[data-rolle='umlager-form']")).toBe(false);
    expect(queryPortal(".ant-drawer-body").textContent)
      .toContain("keinen zweiten aktiven Ort");
  });

  /**
   * ⚠️ DIE QUELLEN SCHLIESSEN STILLGELEGTE SCHRAENKE EIN, DIE ZIELE NICHT — und
   * dazwischen liegt ein Formular, das sich oeffnen laesst und nicht absenden
   * (Review-Befund Codex P2 zu PR #161).
   *
   * Sind alle Schraenke stillgelegt und die Charge liegt nur an der Wurzel, ist
   * die Wurzel der einzige Quellort UND der einzige Zielort. „Nach" filtert den
   * gewaehlten Quellort heraus und steht danach leer da.
   *
   * ⚠️ „Mindestens zwei Orte im Bereich" ist NICHT die Probe: hier sind es zwei
   * (Wurzel plus stillgelegter Schrank), und trotzdem geht nichts.
   */
  it("bietet keine Charge an, fuer die es keinen zweiten aktiven Ort gibt", async () => {
    mocks.getDetail.mockResolvedValue({
      ok: true,
      wert: {
        ...DETAIL,
        chargen: [{
          ...DETAIL.chargen[0],
          orte: [{ id: HANDLAGER_ID, name: "Handlager", menge: 4, zugangshinweis: null }],
        }],
        // Nur die Wurzel ist aktiv — der Schrank ist stillgelegt.
        zielOrte: [
          { id: HANDLAGER_ID, name: "Handlager (ohne Schrank)", zugangshinweis: null },
        ],
        handlagerOrtIds: [HANDLAGER_ID, "schrank-alt"],
      },
    });
    await drawerMounten();
    await zuBuchen("Umlagern");

    expect(existsPortal("[data-rolle='umlager-form']")).toBe(false);
    expect(queryPortal(".ant-drawer-body").textContent)
      .toContain("keinen zweiten aktiven Ort");
  });

  /**
   * DIE GEGENPROBE, und sie ist der Grund, warum die Probe je Charge laeuft:
   * dieselbe Lage, nur liegt die Charge im STILLGELEGTEN Schrank. Genau dafuer
   * legt man einen Schrank still — sie muss an die Wurzel zurueck koennen.
   */
  it("bietet eine Charge an, die aus einem stillgelegten Schrank heraus kann", async () => {
    mocks.getDetail.mockResolvedValue({
      ok: true,
      wert: {
        ...DETAIL,
        chargen: [{
          ...DETAIL.chargen[0],
          orte: [{ id: "schrank-alt", name: "Schrank alt", menge: 4, zugangshinweis: null }],
        }],
        zielOrte: [
          { id: HANDLAGER_ID, name: "Handlager (ohne Schrank)", zugangshinweis: null },
        ],
        handlagerOrtIds: [HANDLAGER_ID, "schrank-alt"],
      },
    });
    await drawerMounten();
    await zuBuchen("Umlagern");

    expect(existsPortal("[data-rolle='umlager-form']")).toBe(true);
    await waehle("Umlagerung Charge", "ZZZ-ALT");
    expect(await optionenVon("Von")).toEqual(["Schrank alt · 4 Stk"]);
    await waehle("Von", "Schrank alt");
    // ⚠️ DER PUNKT DER GEGENPROBE: „Nach" steht NICHT leer da.
    expect(await optionenVon("Nach")).toEqual(["Handlager (ohne Schrank)"]);
  });

  it("bietet als Quelle nur die Handlager-Orte DIESER Charge — kein Fahrzeug", async () => {
    await mitSchraenken();
    await waehle("Umlagerung Charge", "ZZZ-ALT");

    const quellen = await optionenVon("Von");
    expect(quellen.some((text) => text.includes("Schrank 1"))).toBe(true);
    expect(quellen.some((text) => text.includes("GF-Schrank"))).toBe(true);
    // ⚠️ DER KERN DES FILTERS: das Fahrzeug traegt 5 Stueck derselben Charge
    // und steht trotzdem nicht zur Wahl.
    expect(quellen.some((text) => text.includes("RTW 1"))).toBe(false);
    // Die Menge am Ort steht dabei — sonst muesste man sie aus der Tabelle
    // darunter abschreiben.
    expect(quellen.some((text) => text.includes("4 Stk"))).toBe(true);
  });

  it("bietet als Quelle nichts an, was zur anderen Charge nicht passt", async () => {
    await mitSchraenken();
    await waehle("Umlagerung Charge", "AAA-NEU");

    const quellen = await optionenVon("Von");
    expect(quellen.some((text) => text.includes("GF-Schrank"))).toBe(true);
    expect(quellen.some((text) => text.includes("Schrank 1"))).toBe(false);
  });

  it("schickt Charge, Quelle, Ziel und Menge genau so, wie sie gewaehlt wurden", async () => {
    await mitSchraenken();
    await waehle("Umlagerung Charge", "ZZZ-ALT");
    await waehle("Von", "Schrank 1");
    await waehle("Nach", "GF-Schrank");
    await fillPortal("[aria-label='Umlagerungsmenge']", "3");

    await submitPortalForm("[data-rolle='umlager-form']");
    await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });

    expect(mocks.bucheUmlagerung).toHaveBeenCalledTimes(1);
    expect(mocks.bucheUmlagerung.mock.calls[0]![0]).toMatchObject({
      artikelId: "a1",
      chargeId: "c-fefo-1",
      vonLagerortId: "schrank-1",
      nachLagerortId: "schrank-gf",
      menge: 3,
    });
  });

  it("setzt die Quelle zurueck, wenn die Charge wechselt", async () => {
    await mitSchraenken();
    await waehle("Umlagerung Charge", "ZZZ-ALT");
    await waehle("Von", "Schrank 1");
    expect(queryPortal<HTMLInputElement>("[aria-label='Von']")
      .closest(".ant-select")?.textContent).toContain("Schrank 1");

    await waehle("Umlagerung Charge", "AAA-NEU");
    // ⚠️ „Schrank 1" fuehrt von der neuen Charge nichts — bliebe die Wahl
    // stehen, waere sie eine Quelle, die der Server ablehnen MUSS.
    expect(queryPortal<HTMLInputElement>("[aria-label='Von']")
      .closest(".ant-select")?.textContent).not.toContain("Schrank 1");
  });

  /**
   * ⚠️ EIN FELD AUS DER AUSWAHL ZU NEHMEN LOESCHT SEINEN WERT NICHT
   * (Review-Befund Codex P2 zu PR #161). „Nach" filtert den gewaehlten
   * Quellort heraus — das hilft aber nur, wenn die Quelle ZUERST gewaehlt
   * wird. Wer umgekehrt erst das Ziel waehlt und dann denselben Ort als
   * Quelle, behaelt ihn als Formularwert: die Auswahl zeigt die nackte
   * Kennung, und das Absenden laeuft in „Quelle und Ziel muessen verschieden
   * sein" — an einer Bedienfolge, die nichts Falsches tut.
   */
  it("leert das Ziel, wenn es zur neu gewaehlten Quelle wird", async () => {
    await mitSchraenken();
    await waehle("Umlagerung Charge", "ZZZ-ALT");
    // ZIEL ZUERST — in dieser Reihenfolge steht „GF-Schrank" noch zur Wahl.
    await waehle("Nach", "GF-Schrank");
    await waehle("Von", "GF-Schrank");

    expect(auswahlText("Nach"), "das Ziel muss leer sein").toBe("");

    // Und das Absenden laeuft in die FELDpruefung, nicht in die Action: ein
    // stehengebliebenes Ziel haette `bucheUmlagerung` mit von === nach
    // gerufen.
    await submitPortalForm("[data-rolle='umlager-form']");
    await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
    expect(mocks.bucheUmlagerung).not.toHaveBeenCalled();
  });

  /** Die Gegenprobe: ein Ziel, das NICHT die neue Quelle ist, bleibt stehen. */
  it("laesst ein Ziel stehen, das nicht die neue Quelle ist", async () => {
    await mitSchraenken();
    await waehle("Umlagerung Charge", "ZZZ-ALT");
    await waehle("Nach", "Handlager (ohne Schrank)");
    await waehle("Von", "GF-Schrank");

    expect(auswahlText("Nach")).toBe("Handlager (ohne Schrank)");
  });

  /**
   * ⚠️ DIE REGEL MUSS AUCH DIE QUELLENLISTE TREFFEN, nicht nur die Chargenwahl
   * (Review-Befund Codex P2 zu PR #161, vierter — der Nachschlag zum zweiten).
   *
   * Liegt dieselbe Charge an der Wurzel UND in einem stillgelegten Schrank,
   * waehrend kein Schrank aktiv ist, taugt der SCHRANK als Quelle (Ziel: die
   * Wurzel) — die Wurzel aber nicht, denn ein zweites aktives Ziel gibt es
   * nicht. Die Charge wird also angeboten, und genau deshalb darf ihre
   * Quellenliste die Wurzel NICHT fuehren: wer sie waehlte, staende vor einem
   * leeren „Nach".
   */
  it("bietet nur Quellorte an, von denen aus es weitergeht", async () => {
    mocks.getDetail.mockResolvedValue({
      ok: true,
      wert: {
        ...DETAIL,
        chargen: [{
          ...DETAIL.chargen[0],
          orte: [
            { id: HANDLAGER_ID, name: "Handlager", menge: 4, zugangshinweis: null },
            { id: "schrank-alt", name: "Schrank alt", menge: 2, zugangshinweis: null },
          ],
        }],
        // Nur die Wurzel ist aktiv.
        zielOrte: [
          { id: HANDLAGER_ID, name: "Handlager (ohne Schrank)", zugangshinweis: null },
        ],
        handlagerOrtIds: [HANDLAGER_ID, "schrank-alt"],
      },
    });
    await drawerMounten();
    await zuBuchen("Umlagern");

    // Die Charge KANN wandern — aus dem stillgelegten Schrank an die Wurzel.
    expect(existsPortal("[data-rolle='umlager-form']")).toBe(true);
    await waehle("Umlagerung Charge", "ZZZ-ALT");

    // ⚠️ ABER NUR VON DORT. Die Wurzel als Quelle liefe ins Leere.
    expect(await optionenVon("Von")).toEqual(["Schrank alt · 2 Stk"]);

    await waehle("Von", "Schrank alt");
    expect(await optionenVon("Nach")).toEqual(["Handlager (ohne Schrank)"]);
  });

  it("zeigt den Fehlersatz der Action AM Umlagerungsformular", async () => {
    mocks.bucheUmlagerung.mockResolvedValue({
      ok: false,
      fehler: "In „Schrank 1“ liegen nur 4 Stück dieser Charge.",
    });
    await mitSchraenken();
    await waehle("Umlagerung Charge", "ZZZ-ALT");
    await waehle("Von", "Schrank 1");
    await waehle("Nach", "GF-Schrank");

    await submitPortalForm("[data-rolle='umlager-form']");
    await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });

    const formular = queryPortal("[data-rolle='umlager-form']");
    expect(formular.textContent).toContain("liegen nur 4 Stück");
  });

  /**
   * IDA-235 — die Chargentabelle steht nicht mehr unter dem Formular, sondern
   * im Reiter „Übersicht". Wo eine Charge im Handlager liegt, sagt deshalb die
   * Option selbst — und zwar nach DERSELBEN Regel wie „Von": kein Fahrzeug.
   */
  it("nennt in der Chargenwahl, wo die Charge im Handlager liegt", async () => {
    await mitSchraenken();

    expect(await optionenVon("Umlagerung Charge")).toEqual([
      "ZZZ-ALT · 12/26 · Schrank 1: 4, GF-Schrank: 2",
      "AAA-NEU · 03/27 · GF-Schrank: 3",
    ]);
  });

  it("summiert in der Übersicht den Bestand je Ort ueber alle Chargen", async () => {
    await mitSchraenken();
    await reiter("Übersicht");

    const abschnitt = Array.from(queryPortal(".ant-drawer-body").querySelectorAll("section"))
      .find((element) => element.querySelector("h3")?.textContent === "Bestand je Ort");
    const chips = Array.from(abschnitt?.querySelectorAll("span") ?? [])
      .map((element) => element.textContent ?? "");
    // GF-Schrank traegt 2 von ZZZ-ALT und 3 von AAA-NEU.
    expect(chips.some((text) => text.includes("GF-Schrank") && text.endsWith(": 5 Stk"))).toBe(true);
    expect(chips.some((text) => text.includes("Schrank 1") && text.endsWith(": 4 Stk"))).toBe(true);
    expect(chips.some((text) => text.includes("RTW 1") && text.endsWith(": 5 Stk"))).toBe(true);
  });
});

describe("ArtikelDrawer: Packung und Stück (IDA-445)", () => {
  const MIT_PACKUNG = {
    ...DETAIL,
    artikel: { ...DETAIL.artikel, einheit: "Stk.", packungEinheit: "Dose", packungMenge: 50 },
  };

  it("zeigt die Packung und bietet „Auf Stück umstellen“ dann nicht mehr an", async () => {
    mocks.getDetail.mockResolvedValue({ ok: true, wert: MIT_PACKUNG });
    await drawerMounten();
    await reiter("Stammdaten");
    expect(queryPortal("[data-rolle='stammdaten-liste']").textContent).toContain("1 Dose = 50 Stk.");
    expect(existsPortal("[data-rolle='auf-stueck-oeffnen']")).toBe(false);
  });

  it("ohne Packung: „–“ und der Knopf „Auf Stück umstellen“", async () => {
    await drawerMounten();
    await reiter("Stammdaten");
    expect(queryPortal("[data-rolle='stammdaten-liste']").textContent).toContain("Packung–");
    expect(existsPortal("[data-rolle='auf-stueck-oeffnen']")).toBe(true);
  });

  it("speichert eine geänderte Packungsmenge mit beiden Feldern", async () => {
    mocks.getDetail.mockResolvedValue({ ok: true, wert: MIT_PACKUNG });
    mocks.updateArtikel.mockResolvedValue({ ok: true });
    await drawerMounten();
    await bearbeiten();
    await fillPortal("[aria-label='Menge je Packung']", "100");
    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warteAuf(() => mocks.updateArtikel.mock.calls.length === 1, "gespeicherte Packung");
    expect(mocks.updateArtikel).toHaveBeenCalledWith("a1", { packungEinheit: "Dose", packungMenge: 100 });
  });

  it("hält eine halbe Packung im Formular an, ohne zu speichern", async () => {
    await drawerMounten();
    await bearbeiten();
    await fillPortal("[aria-label='Menge je Packung']", "50");
    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warteAuf(
      () => (queryPortal("[data-rolle='stammdaten-form']").textContent ?? "").includes("wie die Packung heißt"),
      "Fehler am Feld Packung",
    );
    expect(mocks.updateArtikel).not.toHaveBeenCalled();
  });

  it("der Dialog nennt die Folgen mit den Zahlen des Artikels und stellt um", async () => {
    mocks.stelleAufStueckUm.mockResolvedValue({ ok: true, wert: { umgebucht: 2, soll: 3 } });
    await drawerMounten();
    await reiter("Stammdaten");
    await clickPortal("[data-rolle='auf-stueck-oeffnen']");
    await warteAuf(() => existsPortal("[data-rolle='auf-stueck-form']"), "Dialog offen");
    await fillPortal("[aria-label='Stück je Packung']", "10");
    await warteAuf(
      () => (queryPortal("[data-rolle='auf-stueck-folgen']").textContent ?? "").includes("7 Stk werden 70 Stk."),
      "Folgen mit Zahlen",
    );
    expect(queryPortal("[data-rolle='auf-stueck-folgen']").textContent)
      .toContain("Mindestbestand: 20 Stk werden 200 Stk.");
    // Gleiche Einheit wie bisher („Stk" gegen „Stk.") weist der Server ab — hier nur der Aufruf.
    await submitPortalForm("[data-rolle='auf-stueck-form']");
    await warteAuf(() => mocks.stelleAufStueckUm.mock.calls.length === 1, "Umstellung gesendet");
    expect(mocks.stelleAufStueckUm).toHaveBeenCalledWith({ artikelId: "a1", faktor: 10, einheit: "Stk." });
  });
});
