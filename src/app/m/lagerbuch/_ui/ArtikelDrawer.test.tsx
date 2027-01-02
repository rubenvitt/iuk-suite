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

/** Die Pillen eines Felds oder einer Umschaltung, über ihren Gruppennamen. */
const pillen = (name: string): HTMLButtonElement[] =>
  Array.from(queryPortal(`[role='group'][aria-label='${name}']`).querySelectorAll("button"));
const moeglich = (name: string): string[] => pillen(name).map((b) => b.textContent ?? "");
const gewaehlt = (name: string): string[] =>
  pillen(name).filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent ?? "");
async function waehle(name: string, text: string): Promise<void> {
  const pille = pillen(name).find((b) => (b.textContent ?? "").includes(text));
  if (!pille) throw new Error(`${name}: „${text}“ fehlt`);
  await clickElement(pille);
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
    <ArtikelDrawer id="a1" onSchliessen={() => {}} fahrzeuge={FAHRZEUGE} />,
  );
  await warteAuf(
    () => (document.body.textContent ?? "").includes("Kompressen steril"),
    "geladener Artikel",
  );
}

const reiter = (name: "Bestand" | "Buchen" | "Angaben" | "Verlauf") => waehle("Ansicht", name);
const buchungsart = (name: "Zugang" | "Entnahme" | "Umlagern") => waehle("Buchungsart", name);

async function zuBuchen(art?: "Zugang" | "Entnahme" | "Umlagern"): Promise<void> {
  await reiter("Buchen");
  if (art) await buchungsart(art);
}

const bearbeiten = () => reiter("Angaben");
const gespeichert = () => warteAuf(
  () => (queryPortal("[data-rolle='stammdaten-form']").textContent ?? "").includes("Gespeichert"), "„Gespeichert“",
);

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
  });

  it("oeffnet auf dem Bestand, ohne ein einziges Eingabefeld", async () => {
    await drawerMounten();

    expect(gewaehlt("Ansicht")).toEqual(["Bestand"]);
    expect(queryPortal(".ant-drawer-body")
      .querySelectorAll("input:not([type='hidden']), textarea, [role='switch']")).toHaveLength(0);
    expect(queryPortal("[data-rolle='artikel-kopf']").textContent).toBe("7 Stkmindestens 20, Fach A1");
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

  it("führt aus dem Verlauf zu allen Buchungen des Artikels", async () => {
    await drawerMounten();
    await reiter("Verlauf");

    const link = Array.from(queryPortal(".ant-drawer-body").querySelectorAll<HTMLAnchorElement>("a"))
      .find((a) => a.textContent === "Alle Buchungen");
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
      queryPortal("[data-rolle='entnahme-form'] button[type='submit']")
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
      queryPortal("[data-rolle='entnahme-form'] button[type='submit']")
        .classList.contains("ant-btn-loading"),
    ).toBe(false);
  });
});

/** IDA-235 — Tippen schreibt nichts; „Speichern" schickt genau das, was sich geaendert hat. */
describe("ArtikelDrawer: Stammdaten", () => {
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
    await gespeichert();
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
    // antd zeigt den Satz einen Takt nach der Markierung.
    await warteAuf(() => queryPortal("[data-rolle='stammdaten-form']").textContent!.includes(satz), "Satz am Feld");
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

  it("verwirft einen Tippfehler, wenn die Schublade ohne Speichern zugeht", async () => {
    await drawerMounten();
    await bearbeiten();
    await fillPortal("[aria-label='Mindestbestand']", "200");
    await unmount();
    await drawerMounten();
    await bearbeiten();
    expect(mocks.updateArtikel).not.toHaveBeenCalled();
    expect(queryPortal<HTMLInputElement>("[aria-label='Mindestbestand']").value).toBe("20");
  });

  it("schreibt bei einem unveraenderten Formular nichts", async () => {
    await drawerMounten();
    await bearbeiten();

    await submitPortalForm("[data-rolle='stammdaten-form']");
    await warte();
    await warte();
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
});

describe("ArtikelDrawer: was zur Wahl steht", () => {
  it("nennt die Ziele der Entnahme mit Namen und fängt beim Verbrauch an", async () => {
    await drawerMounten();
    await zuBuchen("Entnahme");
    expect(moeglich("Wohin")).toEqual(["Verbrauch", "RTW 1", "MTW Bereitschaft", "Rucksack Betreuung"]);
    expect(gewaehlt("Wohin")).toEqual(["Verbrauch"]);
  });

  /** `lagerorte.name` ist nicht eindeutig (DRK-309): gleich heißende Einheiten bleiben unterscheidbar. */
  it("unterscheidet zwei gleich heißende Einheiten", async () => {
    await mount(<ArtikelDrawer
      id="a1" onSchliessen={() => {}} startReiter="buchen"
      fahrzeuge={[
        { id: "f1", name: "Betreuung", kennung: "UE-RK 1", einheitenart: "fahrzeug" },
        { id: "t1", name: "Betreuung", kennung: null, einheitenart: "tasche" },
      ]}
    />);
    await warteAuf(() => existsPortal("[data-rolle='zugang-form']"), "geladener Artikel");
    await buchungsart("Entnahme");
    expect(new Set(moeglich("Wohin")).size).toBe(3);
  });

  it("bewahrt die FEFO-Reihenfolge des Servers und blendet Neufelder bei Bestandscharge aus", async () => {
    await drawerMounten();
    await zuBuchen();
    expect(existsPortal("[aria-label='Chargennummer']")).toBe(true);
    expect(existsPortal("[aria-label='Verfallsmonat']")).toBe(true);
    expect(moeglich("Charge")).toEqual(["Neue Charge", "ZZZ-ALT, 12/26", "AAA-NEU, 03/27"]);

    await waehle("Charge", "ZZZ-ALT");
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

    await gespeichert();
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
    await waehle("Charge", "AAA-NEU");
    await fillPortal("[aria-label='Zugangsmenge']", "5");
    await submitPortalForm("[data-rolle='zugang-form']");
    await warteAuf(() => mocks.bucheZugang.mock.calls.length === 1, "laufender Zugang");

    expect(queryPortal<HTMLInputElement>("[aria-label='Zugangsmenge']").disabled)
      .toBe(true);
    expect(pillen("Charge").every((b) => b.disabled)).toBe(true);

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
    await waehle("Charge", "AAA-NEU");
    await fillPortal("[aria-label='Zugangsmenge']", "5");

    await submitPortalForm("[data-rolle='zugang-form']");
    await warteAuf(
      () => (queryPortal(".ant-drawer-body").textContent ?? "").includes("12 Stk"),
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
    expect(gewaehlt("Wohin")).toEqual([]);

    await waehle("Charge", "AAA-NEU");
    await waehle("Wohin", "Schrank 1");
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
    await waehle("Charge", "AAA-NEU");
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
    await waehle("Charge", "ZZZ-ALT");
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
    expect(pillen("Wohin").every((b) => b.disabled)).toBe(true);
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
    await waehle("Wohin", "RTW 1");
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
    expect(pillen("Charge").every((b) => b.disabled)).toBe(true);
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

  it("sagt im Kopf, dass der Artikel außer Dienst ist", async () => {
    mocks.getDetail.mockResolvedValue({ ok: true, wert: DETAIL_INAKTIV });
    await drawerMounten();
    expect(queryPortal("[data-rolle='artikel-kopf']").textContent).toContain("außer Dienst");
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

describe("ArtikelDrawer: Bestand und Verlauf", () => {
  const zeilen = () => Array.from(queryPortal(".ant-drawer-body").querySelectorAll<HTMLElement>("[data-zeile]"));

  it("zeigt je Charge eine Zeile, die älteste zuerst, und Abgelaufenes rot", async () => {
    await drawerMounten();
    expect(zeilen().map((z) => z.textContent)).toEqual(["HandlagerZZZ-ALT4 Stk12/26", "HandlagerAAA-NEU3 Stk03/27"]);
  });

  /** DRK-297: eine Charge, die nur im Fahrzeug liegt, steht nicht beim Handlager. */
  it("trennt das Handlager von anderen Orten und führt zum Fahrzeug", async () => {
    mocks.getDetail.mockResolvedValue({
      ok: true,
      wert: {
        ...DETAIL,
        chargen: [
          ...DETAIL.chargen,
          {
            id: "c-nur-rtw", chargenNr: "NUR-RTW", verfall: "2026-01", rest: 0, restGesamt: 5,
            orte: [{ id: "f 1", name: "RTW 1", menge: 5, zugangshinweis: null, typ: "fahrzeug" }],
            ampel: "rot" as const, text: "abgelaufen",
          },
        ],
      },
    });
    await drawerMounten();
    const titel = Array.from(queryPortal(".ant-drawer-body").querySelectorAll("h2")).map((h) => h.textContent);
    expect(titel).toEqual(["Im Handlager", "An anderen Orten"]);
    const rtw = zeilen().find((z) => (z.textContent ?? "").includes("NUR-RTW"))!;
    expect((rtw.matches("a") ? rtw : rtw.querySelector("a"))?.getAttribute("href")).toBe("/verwaltung/fahrzeuge/f%201");
  });

  it("sagt, wenn nichts da ist und nichts gebucht wurde", async () => {
    mocks.getDetail.mockResolvedValue({ ok: true, wert: { ...DETAIL, chargen: [], historie: [], mehrVorhanden: false } });
    await drawerMounten();
    expect(drawerText()).toContain("Kein Bestand");
    await reiter("Verlauf");
    expect(drawerText()).toContain("Noch keine Buchungen");
  });

  it("nennt den Weg „Alle Buchungen“ nur, wenn es mehr als die gezeigten gibt", async () => {
    mocks.getDetail.mockResolvedValue({ ok: true, wert: { ...DETAIL, mehrVorhanden: false } });
    await drawerMounten();
    await reiter("Verlauf");
    expect(zeilen()).toHaveLength(1);
    expect(zeilen()[0]!.textContent).toContain("RTW 1 Karte");
    expect(drawerText()).not.toContain("Alle Buchungen");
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
    await waehle("Charge", "ZZZ-ALT");
    expect(moeglich("Von")).toEqual(["Schrank alt, 4 Stk"]);
    await waehle("Von", "Schrank alt");
    // ⚠️ DER PUNKT DER GEGENPROBE: „Nach" steht NICHT leer da.
    expect(moeglich("Nach")).toEqual(["Handlager (ohne Schrank)"]);
  });

  it("bietet als Quelle nur die Handlager-Orte DIESER Charge — kein Fahrzeug", async () => {
    await mitSchraenken();
    await waehle("Charge", "ZZZ-ALT");

    const quellen = moeglich("Von");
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
    await waehle("Charge", "AAA-NEU");

    const quellen = moeglich("Von");
    expect(quellen.some((text) => text.includes("GF-Schrank"))).toBe(true);
    expect(quellen.some((text) => text.includes("Schrank 1"))).toBe(false);
  });

  it("schickt Charge, Quelle, Ziel und Menge genau so, wie sie gewaehlt wurden", async () => {
    await mitSchraenken();
    await waehle("Charge", "ZZZ-ALT");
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
    await waehle("Charge", "ZZZ-ALT");
    await waehle("Von", "Schrank 1");
    expect(gewaehlt("Von")).toEqual(["Schrank 1, 4 Stk"]);

    await waehle("Charge", "AAA-NEU");
    // ⚠️ „Schrank 1" fuehrt von der neuen Charge nichts — bliebe die Wahl
    // stehen, waere sie eine Quelle, die der Server ablehnen MUSS.
    expect(gewaehlt("Von")).toEqual([]);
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
    await waehle("Charge", "ZZZ-ALT");
    // ZIEL ZUERST — in dieser Reihenfolge steht „GF-Schrank" noch zur Wahl.
    await waehle("Nach", "GF-Schrank");
    await waehle("Von", "GF-Schrank");

    expect(gewaehlt("Nach")).toEqual([]);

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
    await waehle("Charge", "ZZZ-ALT");
    await waehle("Nach", "Handlager (ohne Schrank)");
    await waehle("Von", "GF-Schrank");

    expect(gewaehlt("Nach")).toEqual(["Handlager (ohne Schrank)"]);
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
    await waehle("Charge", "ZZZ-ALT");

    // ⚠️ ABER NUR VON DORT. Die Wurzel als Quelle liefe ins Leere.
    expect(moeglich("Von")).toEqual(["Schrank alt, 2 Stk"]);

    await waehle("Von", "Schrank alt");
    expect(moeglich("Nach")).toEqual(["Handlager (ohne Schrank)"]);
  });

  it("zeigt den Fehlersatz der Action AM Umlagerungsformular", async () => {
    mocks.bucheUmlagerung.mockResolvedValue({
      ok: false,
      fehler: "In „Schrank 1“ liegen nur 4 Stück dieser Charge.",
    });
    await mitSchraenken();
    await waehle("Charge", "ZZZ-ALT");
    await waehle("Von", "Schrank 1");
    await waehle("Nach", "GF-Schrank");

    await submitPortalForm("[data-rolle='umlager-form']");
    await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });

    const formular = queryPortal("[data-rolle='umlager-form']");
    expect(formular.textContent).toContain("liegen nur 4 Stück");
  });
});

describe("ArtikelDrawer: Packung und Stück (IDA-445)", () => {
  const MIT_PACKUNG = {
    ...DETAIL,
    artikel: { ...DETAIL.artikel, einheit: "Stk.", packungEinheit: "Dose", packungMenge: 50 },
  };

  it("bietet „Auf Stück umstellen“ nur ohne Packung an", async () => {
    mocks.getDetail.mockResolvedValue({ ok: true, wert: MIT_PACKUNG });
    await drawerMounten();
    await bearbeiten();
    expect(queryPortal<HTMLInputElement>("[aria-label='Packung']").value).toBe("Dose");
    expect(existsPortal("[data-rolle='auf-stueck-oeffnen']")).toBe(false);

    await unmount();
    mocks.getDetail.mockResolvedValue({ ok: true, wert: DETAIL });
    await drawerMounten();
    await bearbeiten();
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
    await bearbeiten();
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
