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

function vorschauZeilen(): HTMLElement[] {
  return queryAll("[data-zeile]");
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
  it("zeigt alle sechs Angaben einer Zeile und hält die Dateireihenfolge", async () => {
    await mount(<VorschauTabelle rows={vorschauAus(CSV_MIT_FEHLER).rows} />);

    expect(query("h2").textContent).toBe("2 Artikel");
    // Nur in der Reihenfolge der Datei lässt sich eine übersprungene Zeile aus dem Bericht wiederfinden.
    expect(vorschauZeilen().map((zeile) => zeile.dataset.zeile)).toEqual(["3", "4"]);
    expect(vorschauZeilen().map((zeile) => zeile.textContent)).toEqual([
      "MullbindeA15 Stkmindestens 20",
      "MullbindeB23 Pkgmindestens 7",
    ]);
  });

  it("nennt die Kategorie vor dem Fach", async () => {
    const { rows } = vorschauAus("Name;Einheit;Fach;Mindestbestand;Startbestand;Kategorie\nPflaster;Pkg;B2;1;4;Wundversorgung");
    await mount(<VorschauTabelle rows={rows} />);
    expect(query("h2").textContent).toBe("1 Artikel");
    expect(vorschauZeilen()[0]?.textContent).toBe("PflasterWundversorgung, B24 Pkgmindestens 1");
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
    const feld = query<HTMLInputElement>("input[type='file']");
    expect(feld.getAttribute("accept")).toBe(".csv,text/csv");
    expect(feld.getAttribute("aria-label")).toBe("CSV-Datei");

    // Der sichtbare Knopf öffnet das unsichtbare Feld.
    const geoeffnet = vi.spyOn(feld, "click").mockImplementation(() => {});
    await clickElement(queryAll("button").find((b) => b.textContent === "CSV-Datei wählen")!);
    expect(geoeffnet).toHaveBeenCalledOnce();
    // Ohne Datei gibt es nichts zu importieren.
    expect(exists("button[data-rolle='import']")).toBe(false);
  });

  it("gibt eine Vorlage mit, die der eigene Parser ohne Fehler liest", async () => {
    await mount(<ImportForm />);
    const vorlage = query<HTMLAnchorElement>("a[download='Artikel.csv']").href;
    const text = decodeURIComponent(vorlage.slice(vorlage.indexOf(",") + 1));
    expect(vorschauAus(text)).toMatchObject({ rows: [{ name: "Mullbinde 6 cm" }], fehler: [] });
  });

  it("zeigt gueltige Vorschau und Parserdiagnostik gleichzeitig", async () => {
    await mount(<ImportForm />);
    await dateiWaehlen(CSV_MIT_FEHLER);

    expect(vorschauZeilen().map((zeile) => zeile.dataset.zeile)).toEqual(["3", "4"]);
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
    expect(vorschauZeilen().map((zeile) => zeile.dataset.zeile)).toEqual(["3", "4"]);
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
    expect(vorschauZeilen().map((zeile) => zeile.textContent)).toEqual(["NeuN11 Stkmindestens 2"]);

    await act(async () => {
      alt.aufloesen(
        "Name;Einheit;Fach;Mindestbestand;Startbestand\nAlt;Pkg;A9;9;8",
      );
      await alt.promise;
    });
    expect(vorschauZeilen().map((zeile) => zeile.textContent)).toEqual(["NeuN11 Stkmindestens 2"]);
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
    expect(exists("button[data-rolle='import']")).toBe(false);
  });
});

describe("Routengrenze", () => {
  it("macht die Importseite dynamisch und setzt Kopf samt Formular zusammen", async () => {
    expect(dynamic).toBe("force-dynamic");
    const seite = await ImportSeite();
    const kinder = Array.isArray(seite.props.children)
      ? seite.props.children
      : [seite.props.children];
    expect(kinder[0].props.titel).toBe("Import");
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
});
