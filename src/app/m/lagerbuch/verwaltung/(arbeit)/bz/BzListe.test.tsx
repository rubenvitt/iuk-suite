// @vitest-environment jsdom

import {
  act,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickElement,
  exists,
  fill,
  mount,
  query,
  queryAll,
  queryPortal,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import s from "../../../_ui/verwaltung.module.css";
import { bzGeraete, lagerorte } from "../../../_db/schema";
import { migrierteTestDb } from "../../../_db/testdb";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { BzListe } from "./BzListe";
import type { BzAnzeigeZeile } from "./bzAnzeige";
import { NeuBzGeraet } from "./NeuBzGeraet";
import { bzSeitenInhalt, dynamic } from "./page";
import { optionTrifft } from "@/core/formular/auswahl";
import { AUSWAHL_VORGABEN } from "@/core/formular/auswahl";
import { ConfigProvider } from "antd";

const mocks = vi.hoisted(() => ({
  geraetSpeichern: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("../../../_actions/bz", () => ({
  geraetSpeichern: (...args: unknown[]) => mocks.geraetSpeichern(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));

const ZEILEN: BzAnzeigeZeile[] = [
  {
    id: "nie",
    name: "Accu-Chek Mobile",
    barcode: "SN-NIE-42",
    standortText: "RTW Nord · Fahrzeug",
    aktiv: true,
    faelligkeitTon: "rot",
    faelligkeitText: "noch nie geprüft",
    letzteKontrolleText: null,
    letzteKontrolleIso: null,
    faellig: true,
    letzteBemerkungText: null,
    beachtungHinweis: null,
    beachtungSeitText: null,
  },
  {
    id: "ueberfaellig",
    name: "Contour Rot",
    barcode: "OVER-2",
    standortText: "Lager Süd · Lager",
    aktiv: true,
    faelligkeitTon: "rot",
    faelligkeitText: "überfällig (seit 3 Tagen)",
    letzteKontrolleText: "07.08. 12:34",
    letzteKontrolleIso: "2026-08-07T10:34:00.000Z",
    faellig: true,
    letzteBemerkungText: "Streifen nachbestellt",
    // ⚠️ BEMERKUNG OHNE BEACHTUNG — genau der Fall aus der Gespraechsnotiz:
    // eine Auskunft ist keine Warnung. Faende der Filter diese Zeile, waere
    // die Ableitung wieder da, die DRK-311 ausschliesst.
    beachtungHinweis: null,
    beachtungSeitText: null,
  },
  {
    id: "heute",
    name: "Gluco Heute",
    barcode: null,
    standortText: "Handlager · Lager",
    aktiv: false,
    faelligkeitTon: "gelb",
    faelligkeitText: "heute fällig",
    letzteKontrolleText: "07.07. 10:00",
    letzteKontrolleIso: "2026-07-07T08:00:00.000Z",
    faellig: true,
    letzteBemerkungText: null,
    // ⚠️ BEACHTUNG OHNE BEMERKUNG — die Gegenprobe: der Hinweis steht am
    // Geraet, nicht an der letzten Kontrolle, und darf allein auftreten.
    beachtungHinweis: "Display flackert beim Einschalten",
    beachtungSeitText: "seit 08.07. 09:15",
  },
  {
    id: "spaeter",
    name: "FreeStyle Zukunft",
    barcode: "FUT-7",
    standortText: "RTW West · Fahrzeug",
    aktiv: true,
    faelligkeitTon: "ok",
    faelligkeitText: "fällig in 8 Tagen",
    letzteKontrolleText: "15.07. 10:00",
    letzteKontrolleIso: "2026-07-15T08:00:00.000Z",
    faellig: false,
    letzteBemerkungText: null,
    beachtungHinweis: null,
    beachtungSeitText: null,
  },
];

const LAGERORTE = [
  { id: "handlager", name: "Handlager", typ: "lager" as const,
    kennung: null, einheitenart: null },
  { id: "rtw-nord", name: "RTW Nord", typ: "fahrzeug" as const,
    kennung: "MS-1", einheitenart: "fahrzeug" as const },
];

const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);

async function warte(): Promise<void> {
  await act(async () => {
    await new Promise((fertig) => setTimeout(fertig, 0));
  });
}

async function warteAuf(pruefen: () => boolean, beschreibung: string): Promise<void> {
  for (let versuch = 0; versuch < 30; versuch++) {
    if (pruefen()) return;
    await warte();
  }
  throw new Error(`Nicht rechtzeitig sichtbar: ${beschreibung}`);
}

function zeilenIds(): Array<string | null> {
  return queryAll("tbody tr[data-row-key]")
    .map((zeile) => zeile.getAttribute("data-row-key"));
}

function elementeVomTyp(wert: ReactNode, typ: unknown): ReactElement[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (!isValidElement(wert)) return [];
  const treffer = wert.type === typ ? [wert] : [];
  const kinder = (wert.props as { children?: ReactNode }).children;
  return [...treffer, ...elementeVomTyp(kinder, typ)];
}

function enthaeltDate(wert: unknown): boolean {
  if (wert instanceof Date) return true;
  if (Array.isArray(wert)) return wert.some(enthaeltDate);
  if (wert && typeof wert === "object") return Object.values(wert).some(enthaeltDate);
  return false;
}

/**
 * Die Freitextsuche laeuft ueber `useEntprellt` — das FELD steht sofort, die
 * ABLEITUNG erst nach der Entprellzeit. Ohne dieses Warten misst der Test den
 * Zustand VOR dem Filtern und meldet das als „Filter wirkt nicht".
 */
async function suchen(wert: string): Promise<void> {
  await fill("input[type='search']", wert);
  await act(async () => {
    await new Promise((fertig) => setTimeout(fertig, 250));
  });
}

/**
 * Einen Spaltenfilter setzen — den Weg, den auch eine Person nimmt: Trichter im
 * Spaltenkopf, Eintraege ankreuzen, „OK". Ohne Eintraege wird zurueckgesetzt.
 *
 * ⚠️ DIE EINTRAEGE WERDEN UMGESCHALTET, NICHT GESETZT: das Menue behaelt seine
 * bisherige Auswahl, ein erneut genannter Eintrag faellt also wieder heraus.
 */
async function spaltenFilter(spalte: string, ...eintraege: string[]): Promise<void> {
  const kopf = queryAll<HTMLElement>("thead th")
    .find((th) => (th.textContent ?? "").includes(spalte));
  const trichter = kopf?.querySelector<HTMLElement>(".ant-table-filter-trigger");
  if (!trichter) throw new Error(`Kein Spaltenfilter an: ${spalte}`);
  await clickElement(trichter);

  // ⚠️ NUR DAS OFFENE MENUE. antd laesst ein einmal geoeffnetes Filtermenue im
  // DOM stehen und blendet es nur aus; ohne diese Einschraenkung traefe „OK"
  // den Knopf eines FRUEHER geoeffneten Menues, und der Filter dieser Spalte
  // bliebe still unangewandt.
  const offen = () =>
    document.body.querySelector<HTMLElement>(
      ".ant-dropdown:not(.ant-dropdown-hidden) .ant-table-filter-dropdown",
    );
  const menue = () => Array.from(offen()?.querySelectorAll<HTMLElement>("li") ?? []);
  await warteAuf(() => menue().length > 0, `Filtermenü zu ${spalte}`);

  for (const text of eintraege) {
    const eintrag = menue().find((li) => (li.textContent ?? "").includes(text));
    if (!eintrag) throw new Error(`Filtereintrag nicht gefunden: ${text}`);
    await clickElement(eintrag);
  }

  // Ohne `ConfigProvider`-Locale beschriftet antd die beiden Knoepfe englisch
  // („Reset"/„OK"); beide Schreibweisen werden akzeptiert.
  const knopf = (muster: RegExp) => Array.from(
    offen()?.querySelectorAll<HTMLButtonElement>("button") ?? [],
  ).find((element) => muster.test(element.textContent ?? ""));

  // „Zuruecksetzen" leert nur die Auswahl; uebernommen wird sie erst mit „OK".
  if (eintraege.length === 0) {
    const leeren = knopf(/Zurücksetzen|Reset/);
    if (!leeren) throw new Error("Kein Zurücksetzen-Knopf im Filtermenü");
    await clickElement(leeren);
  }
  const uebernehmen = knopf(/^OK$/);
  if (!uebernehmen) throw new Error("Kein OK-Knopf im Filtermenü");
  await clickElement(uebernehmen);
  await warte();
}

function knopfMitText(text: string): HTMLElement {
  const knopf = queryAll<HTMLElement>("button")
    .find((element) => (element.textContent ?? "").includes(text));
  if (!knopf) throw new Error(`Knopf nicht gefunden: ${text}`);
  return knopf;
}

async function oeffneDialog(): Promise<void> {
  await clickElement(knopfMitText("Neues BZ-Gerät"));
  await warteAuf(
    () => document.body.querySelector("[role='dialog']") !== null,
    "Dialog für ein neues BZ-Gerät",
  );
}

async function fillPortal(selector: string, wert: string): Promise<void> {
  const input = queryPortal<HTMLInputElement>(selector);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
  if (!setter) throw new Error(`Kein value-Setter für ${selector}`);
  await act(async () => {
    setter.call(input, wert);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function standortAuswaehlen(text: string, suche?: string): Promise<void> {
  const input = queryPortal<HTMLInputElement>("[aria-label='Standort']");
  await act(async () => {
    input.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
  await warte();
  if (suche !== undefined) await fillPortal("[aria-label='Standort']", suche);
  await warte();
  const option = Array.from(document.body.querySelectorAll<HTMLElement>(
    ".ant-select-item-option",
  )).find((element) => (element.textContent ?? "").includes(text));
  if (!option) throw new Error(`Standortoption nicht gefunden: ${text}`);
  await clickElement(option);
  await warte();
}

async function submitPortalForm(): Promise<void> {
  const form = queryPortal<HTMLFormElement>("[data-rolle='neues-bz-geraet']");
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

async function fuellPflichtfelder(): Promise<void> {
  await fillPortal("[aria-label='Name des BZ-Geräts']", "Accu-Chek Neu");
  await standortAuswaehlen("RTW Nord");
  await fillPortal("[aria-label='Level-1-Bezeichnung']", "L1");
  await fillPortal("[aria-label='Level-2-Bezeichnung']", "L2");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.geraetSpeichern.mockResolvedValue({ ok: true, wert: { id: "bz-neu" } });
  vi.spyOn(window, "getComputedStyle")
    .mockImplementation((element) => getComputedStyleOhnePseudo(element));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await unmount();
});

describe("BzListe", () => {
  it("zeigt exakt sieben Spalten, fachliche Werte sowie Detail- und Scannerlinks", async () => {
    await mount(<BzListe zeilen={ZEILEN} lagerorte={LAGERORTE} />);

    /*
     * DRK-311, Reviewrunde 2: beide Freitextzellen sind auf eine Lesebreite
     * gedeckelt, sonst schiebt EIN langer Kommentar aus dem Altbestand die
     * Spalten dahinter aus dem Bild — die Tabelle faehrt `scroll.x:
     * "max-content"`. Der volle Text bleibt im `title`.
     *
     * ⚠️ UEBER `[data-zellentext]` UND NICHT UEBER DEN KLASSENNAMEN (DRK-372):
     * die Klasse liegt seit dem Umzug nach `core/tabelle` in einem CSS-Modul,
     * das dieser Datei nicht gehoert — ein Import von dort waere ein zweiter
     * Weg zu demselben Wert. `data-gekuerzt` ist dabei die eigentliche Aussage:
     * die GERAETELISTE kuerzt auf drei Zeilen, das Logbuch dahinter nicht.
     */
    const bemerkung = query("[data-zellentext][title='Streifen nachbestellt']");
    expect(bemerkung.textContent).toBe("Streifen nachbestellt");
    expect(bemerkung.hasAttribute("data-gekuerzt")).toBe(true);
    expect(queryAll("thead th").map((spalte) => spalte.textContent))
      .toEqual([
        // IDA-393: Status hinter dem Namen; die Bemerkung steht unter dem
        // Zeitpunkt der Kontrolle, zu der sie gehoert (DRK-311), die
        // Beachtung daneben als eigener Status.
        "Gerät", "Status", "Standort", "Fälligkeit", "Letzte Kontrolle",
        "Beachtung",
      ]);
    expect(query<HTMLAnchorElement>("a[href='/verwaltung/bz/nie']").textContent)
      .toBe("Accu-Chek Mobile");
    expect(query<HTMLAnchorElement>("a[href='/verwaltung/bz/scan']").textContent)
      .toContain("Scannen");
    expect(knopfMitText("Neues BZ-Gerät")).toBeDefined();
    expect(query("tr[data-row-key='nie']").textContent)
      .toContain("noch nie geprüft");
    expect(query("tr[data-row-key='nie']").textContent).toContain("–");
    expect(query("tr[data-row-key='heute']").textContent).toContain("inaktiv");
    expect(query("tr[data-row-key='spaeter']").textContent).toContain("15.07. 10:00");
    expect(query("table").getAttribute("aria-label")).toBe("BZ-Geräte");
    expect(exists(".ant-pagination")).toBe(false);

    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/bz/BzListe.tsx",
      "utf8",
    );
    expect(quelle.split(/\r?\n/, 1)[0]).toBe('"use client";');
    expect(quelle).toMatch(/rowKey=["']id["']/);
    // `pagination={false}` und `scroll={{ x: "max-content" }}` standen bis zur
    // Umstellung auf `@/core/tabelle` hier im Quelltext. Beides ist jetzt
    // Vorgabe der `Datentabelle`; geprueft wird die WIRKUNG am DOM — die
    // Pagination oben, die Tabellenbreite hier.
    expect(query<HTMLTableElement>("table").style.width).toBe("max-content");
    expect(quelle).not.toContain("@ant-design/icons");
  });

  it("sucht ausschließlich über Name, Barcode und Lagerort", async () => {
    await mount(<BzListe zeilen={ZEILEN} lagerorte={LAGERORTE} />);

    await suchen("accu");
    expect(zeilenIds()).toEqual(["nie"]);
    await suchen("sn-nie-42");
    expect(zeilenIds()).toEqual(["nie"]);
    await suchen("rtw nord");
    expect(zeilenIds()).toEqual(["nie"]);

    await suchen("überfällig");
    expect(zeilenIds()).toEqual([]);
    await suchen("inaktiv");
    expect(zeilenIds()).toEqual([]);
    await suchen("Lager Süd");
    expect(zeilenIds()).toEqual(["ueberfaellig"]);
  });

  /**
   * Die Haken „fällig/überfällig" und „inaktive ausblenden" standen bis zur
   * Umstellung ueber der Tabelle. Beide sind Spaltenfilter geworden — dieselben
   * Praedikate, nur dort, wo ihre Wirkung sichtbar ist. Ein nie geprueftes
   * Geraet bleibt im Faelligkeitsfilter, weil `faellig` es so sagt.
   */
  it("schneidet Fälligkeits-, Status- und Freitextfilter miteinander", async () => {
    await mount(<BzListe zeilen={ZEILEN} lagerorte={LAGERORTE} />);
    expect(exists(".ant-checkbox-wrapper")).toBe(false);

    await spaltenFilter("Fälligkeit", "fällig/überfällig");
    expect(zeilenIds()).toEqual(["nie", "ueberfaellig", "heute"]);

    await spaltenFilter("Status", "aktiv");
    expect(zeilenIds()).toEqual(["nie", "ueberfaellig"]);

    await suchen("contour");
    expect(zeilenIds()).toEqual(["ueberfaellig"]);
    // Die Trefferanzeige zaehlt die Freitextsuche; die Spaltenfilter zeigen
    // ihre Wirkung im Spaltenkopf.
    expect(query(`.${s.filtertreffer}`).textContent).toBe("1 von 4");
  });

  /**
   * ⚠️ DER BEWEIS, DASS DIE FAELLIGKEIT NICHT UEBER DEN TEXT SORTIERT.
   * „fällig in 8 Tagen" stuende als Zeichenkette vor „noch nie geprüft" und
   * „überfällig (seit 3 Tagen)"; nur ueber die Ampel steht Rot oben.
   */
  it("sortiert die Fälligkeit über die Ampel, nicht über den Chiptext", async () => {
    await mount(<BzListe zeilen={ZEILEN} lagerorte={LAGERORTE} />);

    const kopf = queryAll<HTMLElement>("thead th")
      .find((th) => (th.textContent ?? "").includes("Fälligkeit"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-column-sorters")!);

    expect(zeilenIds()).toEqual(["nie", "ueberfaellig", "heute", "spaeter"]);
  });

  /**
   * ⚠️ DER BEWEIS, DASS DIE LETZTE KONTROLLE NICHT UEBER DEN TEXT SORTIERT.
   * „07.07." steht als Zeichenkette vor „07.08." und „15.07." — aufsteigend
   * waere das 07.07., 07.08., 15.07. Nur ueber `letzteKontrolleIso` ordnet der
   * 15. Juli vor den 7. August; das nie gepruefte Geraet traegt `null` und
   * steht aufsteigend hinten.
   */
  it("sortiert die letzte Kontrolle über den ISO-Stempel, nicht über den Text", async () => {
    await mount(<BzListe zeilen={ZEILEN} lagerorte={LAGERORTE} />);

    const kopf = queryAll<HTMLElement>("thead th")
      .find((th) => (th.textContent ?? "").includes("Letzte Kontrolle"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-column-sorters")!);

    expect(zeilenIds()).toEqual(["heute", "spaeter", "ueberfaellig", "nie"]);
  });

  it("zeigt ohne Daten und ohne Filter den fachlichen Anfangstext", async () => {
    await mount(<BzListe zeilen={[]} lagerorte={LAGERORTE} />);
    expect(document.body.textContent)
      .toContain("Noch keine BZ-Geräte");
  });

  it("erkennt den alleinigen Fälligkeitsfilter für den gefilterten Leertext", async () => {
    await mount(<BzListe zeilen={[ZEILEN[3]]} lagerorte={LAGERORTE} />);
    await spaltenFilter("Fälligkeit", "fällig/überfällig");
    expect(zeilenIds()).toEqual([]);
    expect(document.body.textContent).toContain("Kein Gerät passt zu Suche und Filter.");
  });

  it("erkennt den alleinigen Statusfilter für den gefilterten Leertext", async () => {
    await mount(<BzListe zeilen={[ZEILEN[2]]} lagerorte={LAGERORTE} />);
    await spaltenFilter("Status", "aktiv");
    expect(zeilenIds()).toEqual([]);
    expect(document.body.textContent).toContain("Kein Gerät passt zu Suche und Filter.");
  });
});

describe("NeuBzGeraet", () => {
  it("fordert beide Level-Bezeichnungen sichtbar vor jedem Action-Aufruf", async () => {
    await mount(<NeuBzGeraet lagerorte={LAGERORTE} />);
    await oeffneDialog();
    await fillPortal("[aria-label='Name des BZ-Geräts']", "Accu-Chek Neu");
    await standortAuswaehlen("RTW Nord");
    await submitPortalForm();

    await warteAuf(
      () => (document.body.textContent ?? "").includes("Die Bezeichnung für Level 1 fehlt."),
      "Pflichtfehler für Level 1",
    );
    expect(document.body.textContent).toContain("Die Bezeichnung für Level 2 fehlt.");
    expect(mocks.geraetSpeichern).not.toHaveBeenCalled();
    expect(document.body.querySelector("[role='dialog']")).not.toBeNull();
  });

  it("bindet exakt alle elf Action-Felder direkt an echte Controls", () => {
    const pfad = "src/app/m/lagerbuch/verwaltung/(arbeit)/bz/NeuBzGeraet.tsx";
    const quelle = readFileSync(pfad, "utf8");
    const source = ts.createSourceFile(pfad, quelle, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const felder: string[] = [];

    function besuche(node: ts.Node): void {
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "Form.Item") {
        const nameAttr = node.openingElement.attributes.properties.find(
          (attr): attr is ts.JsxAttribute => ts.isJsxAttribute(attr)
            && attr.name.getText(source) === "name",
        );
        if (nameAttr?.initializer && ts.isStringLiteral(nameAttr.initializer)) {
          felder.push(nameAttr.initializer.text);
          const kinder = node.children.filter(
            (kind) => !ts.isJsxText(kind) || kind.getText(source).trim() !== "",
          );
          expect(kinder, `${nameAttr.initializer.text} hat genau ein direktes Control`)
            .toHaveLength(1);
          expect(
            ts.isJsxElement(kinder[0]) || ts.isJsxSelfClosingElement(kinder[0]),
            `${nameAttr.initializer.text} hat ein direktes JSX-Control`,
          ).toBe(true);
        }
      }
      ts.forEachChild(node, besuche);
    }
    besuche(source);

    expect(felder).toEqual([
      "name",
      "barcode",
      "lagerortId",
      "fachLabel",
      "streifenLot",
      "level1Label",
      "level1Min",
      "level1Max",
      "level2Label",
      "level2Min",
      "level2Max",
    ]);
    expect(quelle.split(/\r?\n/, 1)[0]).toBe('"use client";');
    expect(quelle).toMatch(/<Select<string,\s*LagerortOption>/);
    expect(quelle).not.toMatch(/\bsize\s*=/);
    expect(quelle).not.toMatch(/initialValue/);
    expect(quelle).toMatch(/<Alert[\s\S]*?title=\{fehler\}/);
    expect(quelle).not.toMatch(/<Alert[\s\S]*?message=\{fehler\}/);
    expect(quelle).not.toContain("@ant-design/icons");
  });

  it("filtert Standortoptionen über den sichtbaren Namen", async () => {
    expect(optionTrifft("rtw nord", { value: "rtw-nord", label: "RTW Nord" }))
      .toBe(true);
    expect(optionTrifft("rtw nord", { value: "handlager", label: "Handlager" }))
      .toBe(false);

    await mount(<ConfigProvider select={AUSWAHL_VORGABEN}><NeuBzGeraet lagerorte={LAGERORTE} /></ConfigProvider>);
    await oeffneDialog();
    await standortAuswaehlen("RTW Nord", "rtw nord");
    expect(queryPortal("[aria-label='Standort']").closest(".ant-select")?.textContent)
      .toContain("RTW Nord");
  });

  it("sendet alle zehn Payload-Schlüssel exakt, schließt, leert und aktualisiert einmal", async () => {
    await mount(<NeuBzGeraet lagerorte={LAGERORTE} />);
    await oeffneDialog();
    await fillPortal("[aria-label='Name des BZ-Geräts']", "Accu-Chek Neu");
    await fillPortal("[aria-label='Barcode']", "BZ-NEU-1");
    await standortAuswaehlen("RTW Nord");
    await fillPortal("[aria-label='Streifen-Lot']", "LOT-42");
    await fillPortal("[aria-label='Level-1-Bezeichnung']", "L1");
    await fillPortal("[aria-label='Level-1-Untergrenze']", "40");
    await fillPortal("[aria-label='Level-1-Obergrenze']", "60");
    await fillPortal("[aria-label='Level-2-Bezeichnung']", "L2");
    await fillPortal("[aria-label='Level-2-Untergrenze']", "250");
    await fillPortal("[aria-label='Level-2-Obergrenze']", "350");
    await submitPortalForm();
    await warteAuf(() => mocks.geraetSpeichern.mock.calls.length === 1, "Action-Aufruf");

    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({
      name: "Accu-Chek Neu",
      barcode: "BZ-NEU-1",
      lagerortId: "rtw-nord",
      streifenLot: "LOT-42",
      level1Label: "L1",
      level1Min: 40,
      level1Max: 60,
      level2Label: "L2",
      level2Min: 250,
      level2Max: 350,
    });
    await warteAuf(
      () => document.body.querySelector("[role='dialog']") === null,
      "geschlossener Dialog",
    );
    expect(mocks.refresh).toHaveBeenCalledOnce();

    await oeffneDialog();
    expect(queryPortal<HTMLInputElement>("[aria-label='Name des BZ-Geräts']").value).toBe("");
    expect(queryPortal<HTMLInputElement>("[aria-label='Level-1-Bezeichnung']").value).toBe("");
    expect(queryPortal<HTMLInputElement>("[aria-label='Level-2-Bezeichnung']").value).toBe("");
  });

  it("zeigt einen allgemeinen Actionfehler und erhält Dialog sowie Werte", async () => {
    mocks.geraetSpeichern.mockResolvedValueOnce({
      ok: false,
      fehler: "BZ-Gerät konnte fachlich nicht angelegt werden.",
    });
    await mount(<NeuBzGeraet lagerorte={LAGERORTE} />);
    await oeffneDialog();
    await fuellPflichtfelder();
    await submitPortalForm();

    await warteAuf(
      () => (document.body.textContent ?? "").includes(
        "BZ-Gerät konnte fachlich nicht angelegt werden.",
      ),
      "allgemeiner Actionfehler",
    );
    expect(document.body.querySelector("[role='dialog']")).not.toBeNull();
    expect(queryPortal<HTMLInputElement>("[aria-label='Name des BZ-Geräts']").value)
      .toBe("Accu-Chek Neu");
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("bindet bekannte Feldfehler ans Feld und erhält Dialog sowie Werte", async () => {
    mocks.geraetSpeichern.mockResolvedValueOnce({
      ok: false,
      fehler: "Diesen Barcode hat schon ein anderes Gerät.",
      feldFehler: {
        barcode: "Diesen Barcode hat schon ein anderes Gerät.",
        unbekannt: "darf nicht als Phantomfeld erscheinen",
      },
    });
    await mount(<NeuBzGeraet lagerorte={LAGERORTE} />);
    await oeffneDialog();
    await fuellPflichtfelder();
    await fillPortal("[aria-label='Barcode']", "DOPPELT");
    await submitPortalForm();

    await warteAuf(
      () => (document.body.textContent ?? "").includes("Diesen Barcode hat schon ein anderes Gerät."),
      "Barcode-Feldfehler",
    );
    expect(document.body.textContent).toContain("Diesen Barcode hat schon ein anderes Gerät.");
    expect(document.body.textContent).not.toContain("Phantomfeld");
    expect(queryPortal<HTMLInputElement>("[aria-label='Barcode']").value).toBe("DOPPELT");
    expect(document.body.querySelector("[role='dialog']")).not.toBeNull();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("zeigt bei verworfenem Promise nur den festen Clienttext", async () => {
    mocks.geraetSpeichern.mockRejectedValueOnce(new Error("internes Framework-Geheimnis"));
    await mount(<NeuBzGeraet lagerorte={LAGERORTE} />);
    await oeffneDialog();
    await fuellPflichtfelder();
    await submitPortalForm();

    await warteAuf(
      () => (document.body.textContent ?? "").includes(
        "Das BZ-Gerät konnte nicht angelegt werden. Versuch es bitte noch einmal.",
      ),
      "fester Laufzeitfehler",
    );
    expect(document.body.textContent).not.toContain("internes Framework-Geheimnis");
    expect(document.body.querySelector("[role='dialog']")).not.toBeNull();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});

describe("BZ-Übersichtsseite als Server Component", () => {
  it("liest, projiziert und übergibt nur Date-freie Zeilen sowie aktive Standorte", () => {
    const testDb = migrierteTestDb("lagerbuch-bz-liste-seite-");
    try {
      testDb.db.insert(lagerorte).values([
        {
          id: "rtw-nord",
          name: "RTW Nord",
          typ: "fahrzeug",
          kennung: "UE-RK 137",
          aktiv: true,
          einheitenart: "fahrzeug",
        },
        // DRK-309: eine Tasche in derselben Standortwahl — ohne Kennung.
        {
          id: "tasche-1",
          name: "Sanitätstasche 1",
          typ: "fahrzeug",
          kennung: null,
          aktiv: true,
          einheitenart: "tasche",
        },
        {
          id: "lager-inaktiv",
          name: "Altlager",
          typ: "lager",
          aktiv: false,
        },
      ]).run();
      testDb.db.insert(bzGeraete).values({
        id: "bz-db",
        name: "Accu-Chek DB",
        barcode: "DB-137",
        lagerortId: "rtw-nord",
        aktiv: true,
        createdAt: new Date("2026-08-01T08:00:00Z"),
      }).run();

      const seite = bzSeitenInhalt(testDb.db, new Date("2026-08-07T10:00:00Z"));
      const kopf = elementeVomTyp(seite, SeitenKopf)[0];
      expect((kopf.props as { titel: string }).titel).toBe("BZ-Kontrolle");

      const liste = elementeVomTyp(seite, BzListe)[0];
      const props = liste.props as {
        zeilen: BzAnzeigeZeile[];
        lagerorte: Array<{ id: string; name: string; typ: string }>;
      };
      expect(props.zeilen).toEqual([{
        id: "bz-db",
        name: "Accu-Chek DB",
        barcode: "DB-137",
        standortText: "RTW Nord · Fahrzeug · UE-RK 137",
        aktiv: true,
        faelligkeitTon: "rot",
        faelligkeitText: "noch nie geprüft",
        letzteKontrolleText: null,
        letzteKontrolleIso: null,
        faellig: true,
        letzteBemerkungText: null,
        beachtungHinweis: null,
        beachtungSeitText: null,
      }]);
      /*
       * ⚠️ MIT `kennung` UND `einheitenart` (DRK-309). Das Standortfeld zeigt
       * die Art hinter dem Namen und kann das nur, wenn die Seite sie
       * durchreicht; die Tasche steht deshalb in derselben Menge und trägt die
       * Art weder im Namen noch in einer Kennung.
       */
      expect(props.lagerorte).toEqual([
        { id: "rtw-nord", name: "RTW Nord", typ: "fahrzeug",
          kennung: "UE-RK 137", einheitenart: "fahrzeug", faecher: [] },
        { id: "tasche-1", name: "Sanitätstasche 1", typ: "fahrzeug",
          kennung: null, einheitenart: "tasche", faecher: [] },
        // IDA-450: das Bund-Lager kommt mit der Migration und ist als Standort wählbar.
        { id: "bundlager", name: "Bund-Lager", typ: "lager",
          kennung: null, einheitenart: null, faecher: [] },
        { id: "handlager", name: "Handlager", typ: "lager",
          kennung: null, einheitenart: null, faecher: [] },
      ]);
      expect(enthaeltDate(props)).toBe(false);
    } finally {
      testDb.schliessen();
    }
  });

  it("bleibt dynamisch, dünn und frei von RSC-gefährlichen UI-Importen", () => {
    expect(dynamic).toBe("force-dynamic");
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/bz/page.tsx",
      "utf8",
    );
    // EIN Abruf, wiederverwendet fuer Liste UND Kennzahlleiste — kein zweiter,
    // stiller `bzGeraeteUebersicht`-Aufruf fuer die Kacheln.
    expect(quelle.match(/\bbzGeraeteUebersicht\s*\(/g)).toHaveLength(1);
    expect(quelle).toMatch(/const\s+geraete\s*=\s*bzGeraeteUebersicht\s*\(/);
    expect(quelle).toMatch(/bzAnzeigeZeilen\s*\(\s*geraete\s*\)/);
    expect(quelle).not.toContain("/m/lagerbuch/verwaltung");
    expect(quelle).not.toContain("@ant-design/icons");
    // Seit der Kennzahlleiste importiert die Seite aus "antd" — aber NUR die
    // in Falle 1 (docs/design/README.md) gelisteten, COMPOUND-freien Namen.
    //
    // ⚠️ ALLE Importzeilen pruefen, nicht nur die erste: `.match()` OHNE `/g`
    // liefert nur den ersten Treffer im String, ein zweites `import { Typography }
    // from "antd"` irgendwo darunter waere unsichtbar fuer den Riegel — genau
    // der Schutz, den die fruehere Fassung (`not.toMatch(/from\s+["']antd["']/)`)
    // noch hatte, weil sie auf ein Vorkommen IRGENDWO prueft. `matchAll` mit `/g`
    // haelt diesen Schutz: jede Importzeile bekommt eine eigene Pruefung.
    const antdImports = [...quelle.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']antd["']/g)];
    // Seit `Kennzahlen` (Haarlinie) braucht die Seite gar kein antd mehr; steht wieder eines da, nur diese.
    for (const [, gruppe] of antdImports) {
      const antdNamen = gruppe.split(",").map((n) => n.trim()).filter(Boolean);
      for (const name of antdNamen) {
        expect(["Col", "Row"]).toContain(name);
      }
    }
    expect(quelle).not.toMatch(/\b(?:Form|Table|Modal)\./);
  });
});
