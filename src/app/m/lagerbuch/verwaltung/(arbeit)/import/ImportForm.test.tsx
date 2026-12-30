// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { act } from "react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  clickElement,
  exists,
  mount,
  query,
  queryAll,
  submitForm,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import { parseArtikelCsv } from "../../../_lib/csv";
import {
  Fehlerbericht,
  ImportForm,
  VorschauTabelle,
  vorschauAus,
} from "./ImportForm";
import ImportSeite, { dynamic } from "./page";

const { importArtikelCsvMock } = vi.hoisted(() => ({
  importArtikelCsvMock: vi.fn(),
}));

// Der Riegel der Seite ist hier nicht Gegenstand: `lagerbuch/riegel.test.ts`, `e2e/verwaltungsriegel.spec.ts`.
vi.mock("../../../_lib/zugang", () => ({ requireLagerbuchAdmin: vi.fn() }));

vi.mock("../../../_actions/csv", () => ({
  importArtikelCsv: importArtikelCsvMock,
}));

const CSV_MIT_FEHLER = [
  "Name;Einheit;Fach;Mindestbestand;Startbestand",
  "",
  "Mullbinde;Stk;A1;20;5",
  "Mullbinde;Pkg;B2;7;3",
  "Kaputt;Stk",
].join("\n");

type Aufloesbar<T> = {
  promise: Promise<T>;
  aufloesen: (wert: T) => void;
};

function aufloesbar<T>(): Aufloesbar<T> {
  let aufloesen!: (wert: T) => void;
  const promise = new Promise<T>((fertig) => {
    aufloesen = fertig;
  });
  return { promise, aufloesen };
}

const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);

beforeAll(() => {
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
    getComputedStyleOhnePseudo(element),
  );
});

beforeEach(() => {
  importArtikelCsvMock.mockReset();
  importArtikelCsvMock.mockResolvedValue({
    ok: true,
    wert: { angelegt: 2, fehler: [] },
  });
});

afterEach(async () => {
  await unmount();
});

afterAll(() => vi.restoreAllMocks());

async function dateiWaehlen(text: string): Promise<void> {
  const feld = query<HTMLInputElement>("input[type='file']");
  Object.defineProperty(feld, "files", {
    configurable: true,
    value: [{ name: "artikel.csv", text: async () => text }],
  });
  await act(async () => {
    feld.dispatchEvent(new Event("change", { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function dateilesungStarten(text: Promise<string>, name: string): Promise<void> {
  const feld = query<HTMLInputElement>("input[type='file']");
  Object.defineProperty(feld, "files", {
    configurable: true,
    value: [{ name, text: () => text }],
  });
  await act(async () => {
    feld.dispatchEvent(new Event("change", { bubbles: true }));
    await Promise.resolve();
  });
}

function vorschauZeilen(): HTMLTableRowElement[] {
  return queryAll<HTMLTableRowElement>("tbody tr[data-row-key]");
}

describe("vorschauAus", () => {
  it("benutzt den gemeinsamen Parser samt physischen Zeilennummern", () => {
    expect(vorschauAus(CSV_MIT_FEHLER)).toEqual({
      rows: [
        {
          name: "Mullbinde",
          einheit: "Stk",
          fach: "A1",
          mindestbestand: 20,
          startbestand: 5,
          zeile: 3,
        },
        {
          name: "Mullbinde",
          einheit: "Pkg",
          fach: "B2",
          mindestbestand: 7,
          startbestand: 3,
          zeile: 4,
        },
      ],
      fehler: [
        "Zeile 5: erwartet 5 oder 6 Spalten (Name, Einheit, Fach, Mindestbestand, Startbestand, optional Kategorie), gefunden 2.",
      ],
    });
  });

  it("veraendert den bisherigen Standardvertrag des Parsers nicht", () => {
    const standard = parseArtikelCsv(CSV_MIT_FEHLER);

    expect(standard.rows).toEqual([
      {
        name: "Mullbinde",
        einheit: "Stk",
        fach: "A1",
        mindestbestand: 20,
        startbestand: 5,
      },
      {
        name: "Mullbinde",
        einheit: "Pkg",
        fach: "B2",
        mindestbestand: 7,
        startbestand: 3,
      },
    ]);
    expect(standard.rows.every((zeile) => !("zeile" in zeile))).toBe(true);
  });
});

describe("VorschauTabelle", () => {
  it("rendert genau die sechs Fachspalten und physische Zeilen als stabile Schluessel", async () => {
    await mount(<VorschauTabelle rows={vorschauAus(CSV_MIT_FEHLER).rows} />);

    expect(queryAll("thead th").map((th) => th.textContent)).toEqual([
      "Artikel",
      "Fach",
      "Kategorie",
      "Einheit",
      "Mindestbestand",
      "Startbestand",
    ]);
    expect(vorschauZeilen().map((zeile) => zeile.dataset.rowKey)).toEqual(["3", "4"]);
    // „–" ist die leere Kategoriezelle einer fuenfspaltigen Zeile (DRK-294).
    expect(vorschauZeilen().map((zeile) => zeile.textContent)).toEqual([
      "MullbindeA1–Stk205",
      "MullbindeB2–Pkg73",
    ]);
    expect(queryAll("tbody tr[data-row-key] td")).toHaveLength(12);
  });

  it("traegt Leertext, Aria-Name, Zahlenrollen und horizontalen Scrollvertrag", async () => {
    await mount(<VorschauTabelle rows={vorschauAus(CSV_MIT_FEHLER).rows} />);

    expect(query("table").getAttribute("aria-label")).toBe("Vorschau");
    expect(exists(".ant-pagination")).toBe(false);
    expect(query<HTMLElement>(".ant-table-content").style.overflowX).toBe("auto");
    expect(query<HTMLTableElement>("table").style.width).toBe("max-content");
    expect(query<HTMLTableElement>("table").style.minWidth).toBe("100%");
    // Die Zahlenspalten stehen seit DRK-294 eine Stelle weiter rechts —
    // „Kategorie" sitzt zwischen Fach und Einheit.
    const zellen = queryAll<HTMLTableCellElement>("tbody tr[data-row-key='3'] td");
    expect(zellen[4]?.style.textAlign).toBe("right");
    expect(zellen[5]?.style.textAlign).toBe("right");
    expect(zellen[4]?.querySelector("span")?.style.fontVariantNumeric).toBe("tabular-nums");

    await unmount();
    await mount(<VorschauTabelle rows={[]} />);
    expect(query(".ant-table-placeholder").textContent).toBe(
      "Keine gültige Zeile in der Datei.",
    );
  });
});

describe("Fehlerbericht", () => {
  it("steht als Warnung mit allen konkreten Zeilen neben der Vorschau", async () => {
    await mount(
      <Fehlerbericht
        fehler={[
          "Zeile 5: falsche Spaltenzahl",
          "Zeile 8: Startbestand ist keine Zahl",
        ]}
      />,
    );

    expect(exists(".ant-alert-warning")).toBe(true);
    expect(exists(".ant-alert-error")).toBe(false);
    expect(document.body.textContent).toContain("2 Zeilen werden übersprungen");
    expect(queryAll(".ant-alert-description li").map((zeile) => zeile.textContent)).toEqual([
      "Zeile 5: falsche Spaltenzahl",
      "Zeile 8: Startbestand ist keine Zahl",
    ]);
  });

  it("verschwindet, wenn es nichts zu melden gibt", async () => {
    await mount(<Fehlerbericht fehler={[]} />);
    expect(exists(".ant-alert")).toBe(false);
  });
});

describe("ImportForm", () => {
  it("ist ein echtes antd-Formular mit nacktem Dateifeld statt Upload", async () => {
    await mount(<ImportForm />);

    expect(exists("form.ant-form")).toBe(true);
    expect(exists(".ant-upload")).toBe(false);
    const feld = query<HTMLInputElement>(".ant-form-item input[type='file']");
    expect(feld.getAttribute("accept")).toBe(".csv,text/csv");
    expect(feld.getAttribute("aria-label")).toBe("CSV-Datei wählen");
    const knopf = query<HTMLButtonElement>("button[data-rolle='import']");
    expect(knopf.type).toBe("submit");
    expect(knopf.disabled).toBe(true);
  });

  it("zeigt gueltige Vorschau und Parserdiagnostik gleichzeitig", async () => {
    await mount(<ImportForm />);
    await dateiWaehlen(CSV_MIT_FEHLER);

    expect(vorschauZeilen().map((zeile) => zeile.dataset.rowKey)).toEqual(["3", "4"]);
    expect(document.body.textContent).toContain("Zeile 5: erwartet 5 oder 6 Spalten");
    expect(exists(".ant-alert-warning")).toBe(true);
    expect(query<HTMLButtonElement>("button[data-rolle='import']").disabled).toBe(false);
  });

  it("sendet den unveraenderten Text und behaelt Vorschau plus Diagnostik bei Teilerfolg", async () => {
    const parserFehler = vorschauAus(CSV_MIT_FEHLER).fehler[0]!;
    importArtikelCsvMock.mockResolvedValueOnce({
      ok: true,
      wert: {
        angelegt: 1,
        // Die echte Action übernimmt Parserfehler in dasselbe Ergebnis und
        // ergänzt erst danach transaktionale Zeilenfehler.
        fehler: [parserFehler, "Zeile 4: „Mullbinde“ konnte nicht angelegt werden."],
      },
    });
    await mount(<ImportForm />);
    await dateiWaehlen(CSV_MIT_FEHLER);
    await submitForm();

    expect(importArtikelCsvMock).toHaveBeenCalledTimes(1);
    expect(importArtikelCsvMock).toHaveBeenCalledWith(CSV_MIT_FEHLER);
    expect(document.body.textContent).toContain("1 Artikel angelegt.");
    expect(document.body.textContent).toContain("Zeile 4: „Mullbinde“ konnte nicht angelegt werden.");
    expect(document.body.textContent).toContain("Zeile 5: erwartet 5 oder 6 Spalten");
    expect((document.body.textContent?.match(/Zeile 5: erwartet 5 oder 6 Spalten/g) ?? []))
      .toHaveLength(1);
    expect(vorschauZeilen().map((zeile) => zeile.dataset.rowKey)).toEqual(["3", "4"]);
    expect(query<HTMLButtonElement>("button[data-rolle='import']").disabled).toBe(true);
    await submitForm();
    expect(importArtikelCsvMock).toHaveBeenCalledTimes(1);
  });

  it("serialisiert zwei Submits, solange die erste Action noch aussteht", async () => {
    const antwort = aufloesbar<{
      ok: true;
      wert: { angelegt: number; fehler: string[] };
    }>();
    importArtikelCsvMock.mockReturnValueOnce(antwort.promise);
    await mount(<ImportForm />);
    await dateiWaehlen(
      "Name;Einheit;Fach;Mindestbestand;Startbestand\nMullbinde;Stk;A1;20;5",
    );

    await submitForm();
    await submitForm();
    expect(importArtikelCsvMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      antwort.aufloesen({ ok: true, wert: { angelegt: 1, fehler: [] } });
      await antwort.promise;
    });
    expect(document.body.textContent).toContain("1 Artikel angelegt.");
  });

  it("ignoriert eine spaet aufgeloeste alte Dateilesung", async () => {
    const alt = aufloesbar<string>();
    const neu = aufloesbar<string>();
    await mount(<ImportForm />);

    await dateilesungStarten(alt.promise, "alt.csv");
    await dateilesungStarten(neu.promise, "neu.csv");
    await act(async () => {
      neu.aufloesen(
        "Name;Einheit;Fach;Mindestbestand;Startbestand\nNeu;Stk;N1;2;1",
      );
      await neu.promise;
    });
    expect(vorschauZeilen().map((zeile) => zeile.textContent)).toEqual(["NeuN1–Stk21"]);

    await act(async () => {
      alt.aufloesen(
        "Name;Einheit;Fach;Mindestbestand;Startbestand\nAlt;Pkg;A9;9;8",
      );
      await alt.promise;
    });
    expect(vorschauZeilen().map((zeile) => zeile.textContent)).toEqual(["NeuN1–Stk21"]);
  });

  it("leert nach einem Lesefehler das native Feld fuer die erneute gleiche Auswahl", async () => {
    await mount(<ImportForm />);
    const feld = query<HTMLInputElement>("input[type='file']");
    let dateiwert = "C:\\fakepath\\artikel.csv";
    Object.defineProperty(feld, "value", {
      configurable: true,
      get: () => dateiwert,
      set: (wert: string) => {
        dateiwert = wert;
      },
    });
    Object.defineProperty(feld, "files", {
      configurable: true,
      value: [{
        name: "artikel.csv",
        text: async () => {
          throw new Error("lokales Lesedetail");
        },
      }],
    });

    await act(async () => {
      feld.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(document.body.textContent).toContain(
      "Die CSV-Datei konnte nicht gelesen werden. Bitte erneut versuchen.",
    );
    expect(document.body.textContent).not.toContain("lokales Lesedetail");
    expect(dateiwert).toBe("");
  });

  it("behaelt den Arbeitsstand bei einem fachlichen Action-Fehler", async () => {
    importArtikelCsvMock.mockResolvedValueOnce({
      ok: false,
      fehler: "CSV-Datei konnte nicht importiert werden.",
    });
    await mount(<ImportForm />);
    await dateiWaehlen(CSV_MIT_FEHLER);
    await submitForm();

    expect(document.body.textContent).toContain("CSV-Datei konnte nicht importiert werden.");
    expect(vorschauZeilen()).toHaveLength(2);
    expect(query<HTMLButtonElement>("button[data-rolle='import']").disabled).toBe(false);
  });

  it("faengt Laufzeitfehler mit festem Warntext ab und behaelt den Arbeitsstand", async () => {
    importArtikelCsvMock.mockRejectedValueOnce(new Error("interne Einzelheit"));
    await mount(<ImportForm />);
    await dateiWaehlen(CSV_MIT_FEHLER);
    await submitForm();

    expect(document.body.textContent).toContain(
      "Der CSV-Import konnte nicht abgeschlossen werden. Bitte erneut versuchen.",
    );
    expect(document.body.textContent).not.toContain("interne Einzelheit");
    expect(vorschauZeilen()).toHaveLength(2);
  });

  it("leert den Arbeitsstand erst nach vollstaendigem Erfolg", async () => {
    importArtikelCsvMock.mockResolvedValueOnce({
      ok: true,
      wert: { angelegt: 3, fehler: [] },
    });
    await mount(<ImportForm />);
    await dateiWaehlen(CSV_MIT_FEHLER.replace("Kaputt;Stk", "Kompressen;Pkg;C3;4;0"));
    await submitForm();

    expect(document.body.textContent).toContain("3 Artikel angelegt.");
    expect(vorschauZeilen()).toHaveLength(0);
    expect(query(".ant-table-placeholder").textContent).toBe(
      "Keine gültige Zeile in der Datei.",
    );
    expect(query<HTMLButtonElement>("button[data-rolle='import']").disabled).toBe(true);
  });
});

describe("Routengrenze", () => {
  it("macht die Importseite dynamisch und setzt Kopf samt Formular zusammen", async () => {
    expect(dynamic).toBe("force-dynamic");
    const seite = await ImportSeite();
    const kinder = Array.isArray(seite.props.children)
      ? seite.props.children
      : [seite.props.children];
    expect(kinder[0].props.titel).toBe("CSV-Import");
    expect(kinder[0].props.beschreibung).toContain("Mindestbestand · Startbestand");
    expect(kinder[1].type).toBe(ImportForm);
  });

  it("haelt die Clientgrenze und antd-v6-Alert-API statisch fest", () => {
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/import/ImportForm.tsx",
      "utf8",
    );
    expect(quelle.trimStart().startsWith('"use client";')).toBe(true);
    expect(quelle).not.toMatch(/\bmessage\s*=/);
    expect(quelle).not.toMatch(/\bsuppressHydrationWarning\b|\bssr\s*:\s*false/);
  });
  /**
   * ⚠️ DER BEWEIS, DASS DIE ZAHLENSPALTEN UEBER DIE ZAHL SORTIEREN.
   * Als Zeichenkette stuende „20" vor „7"; nur ueber den Rohwert steht 7 vorn.
   * Ohne Klick bleibt die DATEIREIHENFOLGE stehen — sie ist die einzige, in der
   * sich eine uebersprungene Zeile aus dem Fehlerbericht wiederfinden laesst.
   */
  it("hält die Dateireihenfolge und sortiert den Mindestbestand über die Zahl", async () => {
    await mount(<VorschauTabelle rows={vorschauAus(CSV_MIT_FEHLER).rows} />);

    const schluessel = () => queryAll("tbody tr[data-row-key]")
      .map((zeile) => zeile.getAttribute("data-row-key"));
    expect(schluessel()).toEqual(["3", "4"]);

    const kopf = queryAll<HTMLElement>("thead th")
      .find((zelle) => (zelle.textContent ?? "").includes("Mindestbestand"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-column-sorters")!);
    expect(schluessel()).toEqual(["4", "3"]);
  });

  it("filtert die Vorschau nach Fach über den Spaltenkopf", async () => {
    await mount(<VorschauTabelle rows={vorschauAus(CSV_MIT_FEHLER).rows} />);

    const kopf = queryAll<HTMLElement>("thead th")
      .find((zelle) => (zelle.textContent ?? "").includes("Fach"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-filter-trigger")!);

    const offen = () => document.body.querySelector<HTMLElement>(
      ".ant-dropdown:not(.ant-dropdown-hidden) .ant-table-filter-dropdown",
    );
    const eintrag = Array.from(offen()?.querySelectorAll<HTMLElement>("li") ?? [])
      .find((li) => li.textContent === "B2");
    await clickElement(eintrag!);
    // Ohne `ConfigProvider`-Locale heisst der Knopf englisch; „OK" gilt in beiden.
    const ok = Array.from(offen()?.querySelectorAll<HTMLButtonElement>("button") ?? [])
      .find((knopf) => knopf.textContent === "OK");
    await clickElement(ok!);

    expect(queryAll("tbody tr[data-row-key]").map((zeile) => zeile.getAttribute("data-row-key")))
      .toEqual(["4"]);
  });
});
