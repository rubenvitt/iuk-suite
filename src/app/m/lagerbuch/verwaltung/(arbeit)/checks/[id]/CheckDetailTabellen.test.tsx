// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickElement,
  exists,
  mount,
  query,
  queryAll,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import {
  CheckDetailTabellen,
  type CheckDetailTabellenProps,
} from "./CheckDetailTabellen";
import { ABSCHNITTE } from "./abweichungen";

/**
 * DER RAHMEN UM DIE BREITE DARSTELLUNG (DRK-451).
 *
 * ⚠️ SEIT DIESE TABELLE EINE `Kartentabelle` IST, STEHT JEDE ZEILE ZWEIMAL IM
 * BAUM — einmal als Tabellenzeile, einmal als Karte. jsdom wertet die Media
 * Query nicht aus, dort sind also BEIDE „da", und ein Greifer ueber eine
 * Klasse oder eine `data-rolle` findet jeden Wert doppelt.
 *
 * ⚠️ `thead`- UND `tbody`-GREIFER BRAUCHEN IHN NICHT — eine Karte hat weder
 * das eine noch das andere. Eingerahmt wird nur, was ohne sie greift.
 */
const BREIT = '[data-rolle="breitansicht"]';


const GEFUELLT: CheckDetailTabellenProps = {
  abgleichZeilen: [{
    id: "artikel-1",
    artikel: "Verbandpäckchen",
    sollText: "11",
    istText: "22",
    korrekturText: "33",
    nachgefuelltText: "44",
    // Die Rohzahlen fahren mit, weil die Spalten danach sortieren — die
    // `…Text`-Felder sind `String(…)` und ordneten „10" vor „2".
    sollZahl: 11,
    istZahl: 22,
    korrekturZahl: 33,
    nachgefuelltZahl: 44,
    offenZahl: 5,
    offenChip: { text: "fehlt 5", ton: "rot", zeichen: "warnung" },
  }],
  nachfuellZeilen: [{
    id: "position-1",
    fachText: "Fach 7",
    artikelText: "Verbandpäckchen",
    einheitText: "Stk.",
    sollText: "55",
    istText: "66",
    sollZahl: 55,
    istZahl: 66,
    lueckeZahl: 3,
    zuVielZahl: 0,
    lueckeChip: { text: "3 fehlten", ton: "rot", zeichen: "warnung" },
  }],
  geraeteZeilen: [{
    id: "geraet-1",
    name: "Defibrillator",
    vorhandenChip: { text: "vorhanden", ton: "ok", zeichen: null },
    zustandChip: { text: "Gebrauchsspuren", ton: "gelb", zeichen: null },
    bemerkungText: "Elektroden prüfen",
  }],
  flaschenZeilen: [{
    id: "flasche-1",
    name: "O2 klein",
    druck: { darstellung: "mono", text: "150 bar", ton: null },
    druckZahl: 150,
    fuellstandChip: { text: "50 %", ton: "ok", zeichen: null },
    // IDA-448: getauscht im Check.
    etikettChip: { text: "getauscht, Verfall 03/29", ton: "ok", zeichen: null },
  }, {
    id: "flasche-ohne-druck",
    name: "O2 ungemessen",
    druck: { darstellung: "chip", text: "nicht gemessen", ton: "grau" },
    druckZahl: null,
    fuellstandChip: { text: "nicht gemessen", ton: "grau", zeichen: null },
  }],
  verfallZeilen: [{
    id: "verfall-1",
    artikel: "Kompressen",
    verfallText: "2026-08",
    statusChip: { text: "läuft bald ab", ton: "gelb", zeichen: null },
  }],
  nachfuellLeertext: "Keine Einzelposition erfasst.",
};

const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);

function hatUseClientAlsErsteDirektive(quelle: string): boolean {
  const source = ts.createSourceFile(
    "client.tsx",
    quelle,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const [ersteAnweisung] = source.statements;
  return Boolean(
    ersteAnweisung
    && ts.isExpressionStatement(ersteAnweisung)
    && ts.isStringLiteral(ersteAnweisung.expression)
    && ersteAnweisung.expression.text === "use client",
  );
}

function zellenTexte(id: string): string[] {
  return Array.from(
    query(`tr[data-row-key='${id}']`).querySelectorAll("td"),
    (zelle) => zelle.textContent ?? "",
  );
}

beforeEach(() => {
  vi.spyOn(window, "getComputedStyle")
    .mockImplementation((element) => getComputedStyleOhnePseudo(element));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await unmount();
});

describe("CheckDetailTabellen", () => {
  it("rendert jede der fünf Tabellen mit einer gefüllten DTO-Zeile", async () => {
    // Ganz aufgeklappt (IDA-236): sonst stuende von den beiden Flaschen nur die
    // ungemessene da — die gemessene mit 50 % ist keine Abweichung.
    await mount(<CheckDetailTabellen {...GEFUELLT} alleAnfangs={[...ABSCHNITTE]} />);

    expect(queryAll(".ant-card-head-title").map((titel) => titel.textContent)).toEqual([
      "Abgleich",
      "Nachfüllung (je Fach)",
      "Geräte",
      "Sauerstoff",
      "Verfall (gegen heute gerechnet)",
    ]);
    const tabellen = queryAll<HTMLTableElement>("table");
    expect(tabellen.map((tabelle) => tabelle.getAttribute("aria-label"))).toEqual([
      "Abgleich",
      "Nachfüllung je Fach",
      "Geräte im Check",
      "Sauerstoff im Check",
      "Verfallsmeldungen des Checks",
    ]);
    expect(tabellen.map((tabelle) =>
      Array.from(tabelle.querySelectorAll("thead th"), (spalte) => spalte.textContent)))
      .toEqual([
        ["Artikel", "Soll", "Gezählt", "Korrigiert", "Nachgefüllt", "Offen"],
        ["Fach", "Artikel", "Soll", "Gezählt", "Stand im Fach"],
        ["Gerät", "Vorhanden", "Zustand", "Bemerkung"],
        ["Flasche", "Druck", "Füllstand", "Etikett"],
        ["Artikel", "Verfall", "Status"],
      ]);

    expect(zellenTexte("artikel-1")).toEqual([
      "Verbandpäckchen", "11", "22", "33", "44", "fehlt 5",
    ]);
    expect(zellenTexte("position-1")).toEqual([
      "Fach 7", "Verbandpäckchen Stk.", "55", "66", "3 fehlten",
    ]);
    expect(zellenTexte("geraet-1")).toEqual([
      "Defibrillator", "vorhanden", "Gebrauchsspuren", "Elektroden prüfen",
    ]);
    expect(zellenTexte("flasche-1")).toEqual(["O2 klein", "150 bar", "50 %", "getauscht, Verfall 03/29"]);
    expect(zellenTexte("flasche-ohne-druck"))
      .toEqual(["O2 ungemessen", "nicht gemessen", "nicht gemessen", "—"]);
    expect(zellenTexte("verfall-1"))
      .toEqual(["Kompressen", "2026-08", "läuft bald ab"]);
    const druckGemessen = query("tr[data-row-key='flasche-1'] td:nth-child(2)");
    expect(druckGemessen.querySelector(`[data-statuschip]`)).toBeNull();
    // Mono-Indirektion (Task 5): SCHRIFT.mono bezieht die Familie seit dem
    // Adapter ueber `core/theme/schrift.ts` — `--font-mono`, die ROLLE, statt
    // der Familie. `--font-geist-mono` steht seit 2026-08-12 nur noch in der
    // `next/font`-Registrierung (`app/layout.tsx`) und in der Aufloesung in
    // `app/globals.css`; kein Konsument nennt sie mehr direkt.
    expect(druckGemessen.querySelector<HTMLElement>("span")?.style.fontFamily)
      .toBe("var(--font-mono)");
    const druckUngemessen = query(
      "tr[data-row-key='flasche-ohne-druck'] td:nth-child(2)",
    );
    expect(druckUngemessen.querySelector(`[data-statuschip=neutral]`)).not.toBeNull();
    expect(Array.from(
      document.querySelectorAll("tbody [data-zeichen]"),
      (zeichen) => zeichen.getAttribute("data-zeichen"),
    )).toEqual(["warnung", "warnung"]);
    expect(queryAll(`${BREIT} [data-statuschip=fehler]`).length).toBeGreaterThanOrEqual(2);
    expect(queryAll(`${BREIT} [data-statuschip=ok]`).length).toBeGreaterThanOrEqual(2);
    expect(queryAll(`${BREIT} [data-statuschip=warnung]`).length).toBeGreaterThanOrEqual(2);
    expect(exists(".ant-pagination")).toBe(false);

    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/checks/[id]/CheckDetailTabellen.tsx",
      "utf8",
    );
    expect(hatUseClientAlsErsteDirektive(quelle)).toBe(true);
    expect(hatUseClientAlsErsteDirektive('"use strict";\n"use client";'))
      .toBe(false);
    expect(quelle.match(/rowKey=["']id["']/g)).toHaveLength(5);
    // `pagination={false}` und `scroll={{ x: "max-content" }}` standen bis zur
    // Umstellung auf `@/core/tabelle` fuenfmal im Quelltext. Beides ist jetzt
    // Vorgabe der `Datentabelle`; geprueft wird die WIRKUNG am DOM — die
    // Pagination oben, die Breite aller fuenf Tabellen hier.
    expect(queryAll<HTMLTableElement>("table").map((tabelle) => tabelle.style.width))
      .toEqual(["max-content", "max-content", "max-content", "max-content", "max-content"]);
  });

  it("nennt beim Verwaltungscheck die Ist-Spalte „Gezählt (gebucht)“ — auch mit Bewegungsspalten", async () => {
    // Dort steht Ist − mitgezählt Aufgefülltes (der gebuchte Abgleich), nicht die Summe der Fächer.
    await mount(<CheckDetailTabellen {...GEFUELLT} istGebucht bewegungsSpalten alleAnfangs={[...ABSCHNITTE]} />);
    const abgleich = queryAll<HTMLTableElement>("table")[0]!;
    expect(Array.from(abgleich.querySelectorAll("thead th"), (spalte) => spalte.textContent)).toEqual([
      "Artikel", "Soll", "Gezählt (gebucht)", "Korrigiert", "Nachgefüllt",
      "Ausgesondert", "Zurückgelegt", "Aufgefüllt", "Offen",
    ]);
  });

  it("behält alle fünf Leertexte einschließlich Altformat-Erklärung bei", async () => {
    await mount(
      <CheckDetailTabellen
        abgleichZeilen={[]}
        nachfuellZeilen={[]}
        geraeteZeilen={[]}
        flaschenZeilen={[]}
        verfallZeilen={[]}
        nachfuellLeertext="Dieser Check stammt aus dem alten Format — Einzelpositionen sind darin nicht enthalten."
      />,
    );

    expect(document.body.textContent).toContain("Keine Positionen erfasst.");
    expect(document.body.textContent)
      .toContain("Dieser Check stammt aus dem alten Format — Einzelpositionen sind darin nicht enthalten.");
    expect(document.body.textContent).toContain("Keine Geräte in diesem Check.");
    expect(document.body.textContent).toContain("Keine Flaschen in diesem Check.");
    expect(document.body.textContent).toContain("Keine Verfallsangabe in diesem Check.");
  });

  it("ersetzt bei unlesbarem Ergebnis ALLE fünf Leertexte durch denselben Satz", async () => {
    /**
     * §11.5 Zustand 27, Review-Fund Minor 3. Jeder der fünf Vorgabetexte
     * BEHAUPTET etwas („Keine Geräte in diesem Check.") — bei zerstörtem
     * `ergebnis` hat das niemand geprüft, und die Tabellen widersprächen sonst
     * der Warnung über ihnen. EIN Text für alle fünf, weil es EINE Ursache ist;
     * `nachfuellLeertext` wird dabei mit überschrieben, sonst stünde
     * ausgerechnet dort noch die Behauptung.
     */
    const SATZ = "Das Ergebnis dieses Checks ist nicht lesbar.";
    await mount(
      <CheckDetailTabellen
        abgleichZeilen={[]}
        nachfuellZeilen={[]}
        geraeteZeilen={[]}
        flaschenZeilen={[]}
        verfallZeilen={[]}
        nachfuellLeertext="Keine Einzelposition erfasst."
        ersatzLeertext={SATZ}
      />,
    );

    /*
     * ⚠️ GEZAEHLT WIRD IN DER BREITEN DARSTELLUNG (DRK-451). Seit die fuenf
     * Tabellen `Kartentabelle`n sind, steht jeder Leertext ZWEIMAL im Baum —
     * einmal an der Tabelle, einmal an der Kartenliste daneben. Ueber
     * `document.body` kaemen also zehn Treffer heraus, und „zehn statt fuenf"
     * liest sich wie ein doppelt gerendertes Bauteil. Die Aussage ist
     * unveraendert: FUENF Tabellen, EIN Satz.
     */
    /*
     * ⚠️ SEIT IDA-236 STEHEN LEERE ABSCHNITTE ALS ZEILE IN DER SAMMELKARTE,
     * nicht mehr als leere Tabelle — der Satz ist derselbe, er steht nur
     * einmal je Abschnitt statt doppelt (Tabelle und Kartenliste). Die
     * Aussage bleibt: FUENF Abschnitte, EIN Satz.
     */
    expect(queryAll('[data-rolle="breitansicht"]'), "keine leere Tabelle mehr").toHaveLength(0);
    const zeilen = queryAll('[data-rolle="check-ruhiger-abschnitt"]');
    expect(zeilen, "fuenf Abschnitte, fuenf Zeilen").toHaveLength(5);
    const treffer = zeilen.filter((zeile) => (zeile.textContent ?? "").includes(SATZ));
    expect(treffer).toHaveLength(5);
    expect(document.body.textContent).not.toContain("Keine Positionen erfasst.");
    expect(document.body.textContent).not.toContain("Keine Einzelposition erfasst.");
    expect(document.body.textContent).not.toContain("Keine Geräte in diesem Check.");
    expect(document.body.textContent).not.toContain("Keine Flaschen in diesem Check.");
    expect(document.body.textContent).not.toContain("Keine Verfallsangabe in diesem Check.");
  });
  /**
   * ⚠️ DER BEWEIS, DASS DIE ZAHLENSPALTEN UEBER DEN ROHWERT SORTIEREN.
   * `sollText` ist `String(…)`; als Zeichenkette stuende „11" vor „9". Nur
   * ueber `sollZahl` steht 9 vorn.
   */
  it("sortiert die Soll-Spalte des Abgleichs über die Zahl, nicht über den Text", async () => {
    const neun: CheckDetailTabellenProps["abgleichZeilen"][number] = {
      ...GEFUELLT.abgleichZeilen[0]!,
      id: "artikel-neun",
      artikel: "Neun",
      sollText: "9",
      sollZahl: 9,
    };
    await mount(
      <CheckDetailTabellen {...GEFUELLT} abgleichZeilen={[GEFUELLT.abgleichZeilen[0]!, neun]} />,
    );

    const abgleich = queryAll<HTMLElement>("table")[0]!;
    const kopf = Array.from(abgleich.querySelectorAll<HTMLElement>("thead th"))
      .find((th) => (th.textContent ?? "").includes("Soll"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-column-sorters")!);

    expect(Array.from(
      abgleich.querySelectorAll("tbody tr[data-row-key]"),
      (zeile) => zeile.getAttribute("data-row-key"),
    )).toEqual(["artikel-neun", "artikel-1"]);
  });

  /** Der Offen-Filter loest die Frage „was fehlt noch?" am Spaltenkopf. */
  it("filtert den Abgleich auf die vollständigen Zeilen", async () => {
    const vollstaendig: CheckDetailTabellenProps["abgleichZeilen"][number] = {
      ...GEFUELLT.abgleichZeilen[0]!,
      id: "artikel-voll",
      artikel: "Vollständig",
      offenZahl: 0,
      offenChip: { text: "vollständig", ton: "ok", zeichen: null },
    };
    await mount(
      <CheckDetailTabellen
        {...GEFUELLT}
        abgleichZeilen={[GEFUELLT.abgleichZeilen[0]!, vollstaendig]}
      />,
    );

    const abgleich = queryAll<HTMLElement>("table")[0]!;
    const kopf = Array.from(abgleich.querySelectorAll<HTMLElement>("thead th"))
      .find((th) => (th.textContent ?? "").includes("Offen"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-filter-trigger")!);

    const offen = () => document.body.querySelector<HTMLElement>(
      ".ant-dropdown:not(.ant-dropdown-hidden) .ant-table-filter-dropdown",
    );
    const eintrag = Array.from(offen()?.querySelectorAll<HTMLElement>("li") ?? [])
      .find((li) => li.textContent === "vollständig");
    await clickElement(eintrag!);
    // Ohne `ConfigProvider`-Locale heisst der Knopf englisch; „OK" gilt in beiden.
    const ok = Array.from(offen()?.querySelectorAll<HTMLButtonElement>("button") ?? [])
      .find((knopf) => knopf.textContent === "OK");
    await clickElement(ok!);

    expect(Array.from(
      abgleich.querySelectorAll("tbody tr[data-row-key]"),
      (zeile) => zeile.getAttribute("data-row-key"),
    )).toEqual(["artikel-voll"]);
  });

  describe("zuerst nur die Abweichungen (IDA-236)", () => {
    const ruhig: CheckDetailTabellenProps["abgleichZeilen"][number] = {
      ...GEFUELLT.abgleichZeilen[0]!,
      id: "artikel-ruhig",
      artikel: "Ruhig",
      sollText: "4", istText: "4", korrekturText: "0", nachgefuelltText: "0",
      sollZahl: 4, istZahl: 4, korrekturZahl: 0, nachgefuelltZahl: 0, offenZahl: 0,
      offenChip: { text: "vollständig", ton: "ok", zeichen: null },
    };
    const zeilenIn = (beschriftung: string) => Array.from(
      document.querySelectorAll(`${BREIT} table[aria-label='${beschriftung}'] tbody tr[data-row-key]`),
      (zeile) => zeile.getAttribute("data-row-key"),
    );
    const knopf = (text: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
      .find((b) => b.textContent === text);

    it("zeigt beim Öffnen nur die abweichende Zeile, mit Zähler und Umschalter", async () => {
      const ersetzen = vi.spyOn(window.history, "replaceState");
      await mount(
        <CheckDetailTabellen {...GEFUELLT} abgleichZeilen={[GEFUELLT.abgleichZeilen[0]!, ruhig]} />,
      );

      expect(zeilenIn("Abgleich")).toEqual(["artikel-1"]);
      const abgleich = query("#abschnitt-abgleich");
      expect(abgleich.textContent).toContain("1 von 2 Artikeln mit Abweichung");
      // Beim Öffnen schreibt die Insel nichts in die Adresse — sie stimmt schon.
      expect(ersetzen).not.toHaveBeenCalled();

      await clickElement(knopf("Alle anzeigen")!);
      expect(zeilenIn("Abgleich")).toEqual(["artikel-1", "artikel-ruhig"]);
      expect(abgleich.textContent).toContain("Alle 2 Artikel · 1 mit Abweichung");
      expect(String(ersetzen.mock.calls.at(-1)?.[2])).toMatch(/\?alle=abgleich$/);

      await clickElement(knopf("Nur Abweichungen")!);
      expect(zeilenIn("Abgleich")).toEqual(["artikel-1"]);
      expect(String(ersetzen.mock.calls.at(-1)?.[2])).not.toMatch(/alle=/);
    });

    it("ohne Umschalter, wenn jede Zeile abweicht", async () => {
      await mount(<CheckDetailTabellen {...GEFUELLT} />);
      expect(query("#abschnitt-abgleich").querySelector("[data-rolle='check-abschnitt-stand']"))
        .toBeNull();
      expect(zeilenIn("Abgleich")).toEqual(["artikel-1"]);
    });

    it("fasst einen Abschnitt ohne Abweichung zu einer Zeile zusammen und klappt ihn auf", async () => {
      await mount(<CheckDetailTabellen {...GEFUELLT} abgleichZeilen={[ruhig]} />);

      // Keine Tabelle, eine Zeile — mit der Zahl, damit „keine" nicht nach leer klingt.
      expect(zeilenIn("Abgleich")).toEqual([]);
      const zeile = query("#abschnitt-abgleich");
      expect(zeile.getAttribute("data-rolle")).toBe("check-ruhiger-abschnitt");
      expect(zeile.textContent).toContain("Abgleich");
      expect(zeile.textContent).toContain("keine Abweichung (1 Artikel)");

      await clickElement(knopf("Anzeigen")!);
      expect(zeilenIn("Abgleich")).toEqual(["artikel-ruhig"]);
      expect(exists("[data-rolle='check-ruhiger-abschnitt']#abschnitt-abgleich")).toBe(false);
      // Der gedrückte Knopf ist weg; der Fokus landet auf seinem Gegenstück.
      const zurueck = knopf("Ausblenden")!;
      expect(document.activeElement).toBe(zurueck);

      await clickElement(zurueck);
      expect(zeilenIn("Abgleich")).toEqual([]);
      expect(document.activeElement?.textContent).toBe("Anzeigen");
    });

    it("öffnet die Abschnitte aus der Adresse ganz", async () => {
      await mount(
        <CheckDetailTabellen {...GEFUELLT} abgleichZeilen={[ruhig]} alleAnfangs={["abgleich"]} />,
      );
      expect(zeilenIn("Abgleich")).toEqual(["artikel-ruhig"]);
      expect(query("#abschnitt-abgleich").textContent).toContain("1 Artikel · keine Abweichung");
    });

    it("nennt einen leeren Abschnitt nie „ohne Abweichung“", async () => {
      await mount(<CheckDetailTabellen {...GEFUELLT} geraeteZeilen={[]} />);
      const zeile = query("#abschnitt-geraete");
      expect(zeile.textContent).toContain("Keine Geräte in diesem Check.");
      expect(zeile.textContent).not.toContain("Abweichung");
      expect(zeile.querySelector("button")).toBeNull();
    });
  });
});
