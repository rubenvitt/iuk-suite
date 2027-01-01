// @vitest-environment jsdom
// src/app/m/radio/admin/(arbeit)/geraete/GeraeteTabelle.test.tsx
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

/**
 * INSEL 1 — DIE GERAETELISTE (`Spec:4490-4553`, §5.6.1; Aufgabe V13).
 *
 * ⛔ `// @vitest-environment jsdom` ALS ERSTE ZEILE. `vitest.config.ts:7` setzt
 * `environment: "node"` global und kennt kein `environmentMatchGlobs`; ohne die Zeile
 * stirbt jeder `mount()` an `document is not defined` (Vorbild `_ui/GeraeteListe.test.tsx:1`).
 *
 * ⛔ DAS ETABLIERTE HARNESS, KEIN ZWEITES (`CLAUDE.md`, „Tests"):
 * `src/app/m/qr/_lib/test-dom.tsx`.
 *
 * ⚠️ WAS DIESE DATEI STRUKTURELL NICHT SEHEN KANN, und es steht hier, statt verschwiegen zu
 * werden: **Falle 9**. In jsdom gibt es keine RSC-Grenze — eine `render`-Funktion, die aus
 * einer Server Component ueber die Grenze ginge, ist hier ein gewoehnlicher Funktionswert.
 * Zoege jemand `COLUMN_DEFS` nach `_lib/` und liesse die Server Component sie durchreichen,
 * bliebe JEDER Fall dieser Datei gruen. Denselben blinden Fleck hat `pagination` an der
 * Tabelle. ⛔ Beides ist der Grund, warum der Playwright-Fall aus `Spec:4878`
 * PFLICHTBESTANDTEIL ist und nicht Nachbesserung — Eigentuemer ist Aufgabe V23.
 *
 * ✅ DER ZWEITE BLINDE FLECK WAR DIE BREITE, UND ER IST SEIT DRK-472 ZU. Bis DRK-451 schaltete
 * die Insel per `Grid.useBreakpoint()` um, und jsdom sah nur den MOBILEN Zweig. Seit `Schmalkarten`
 * per CSS umschaltet, stehen BEIDE Darstellungen im Baum; der Block „die breite Darstellung" am
 * Ende dieser Datei misst Kopf, Zellen, Sortierpfeil und Zeilenklick an der echten Tabelle. Welche
 * SICHTBAR ist, sieht jsdom nie (keine Media Query) — das misst der e2e-Fall „DRK-472".
 */

const INSEL_ORDNER = "src/app/m/radio/admin/(arbeit)/geraete";
const QUELLE_TABELLE = `${INSEL_ORDNER}/GeraeteTabelle.tsx`;
const QUELLE_SEITE = `${INSEL_ORDNER}/page.tsx`;

/**
 * Die AEUSSERE Adresse des CSV-Exports (V22). ⛔ Sie steht hier als Literal und wird gegen
 * `VERWALTUNGS_PFADE` (`_lib/routen.ts:66`) gehalten — ein Vergleich, der den Wert AUS der
 * Karte zieht, waere gegen sich selbst wahr und faenge eine Umbenennung nicht.
 */
const EXPORT_PFAD = "/admin/geraete/export";

/**
 * DIE FUENF DATEIEN DER INSEL — ⛔ GEFUNDEN, NICHT AUFGEZAEHLT (Ruling **R-V11-1**,
 * `.superpowers/sdd/planteil4/progress.md`, Abschnitt „Rulings").
 *
 * ⛔ WARUM DAS DER UNTERSCHIED IST, DER ZAEHLT — gemessen in der Schlusspruefung zu V13
 * (`.superpowers/sdd/planteil4/REVIEW-V13.md:101`, Fund M2): eine SECHSTE Datei in diesem
 * Verzeichnis, ohne Bauform-Direktive UND mit einem Wertimport aus `_db/schema`, liess
 * `Test Files 59 passed (59)` · `Tests 802 passed | 5 todo (807)` stehen — beide Scans
 * dieser Datei lasen damals eine handgeschriebene Fuenfernamen-Liste und sahen sie nicht.
 *
 * ⛔ DER AUSSCHLUSS STEHT AM BLATT UND NICHT AM AST (Ruling **R-V11-3**): gefiltert wird
 * ueber Endung und Dateinamen, nicht ueber ein uebersprungenes Verzeichnis. Ausgenommen sind
 * genau die Namen, die Next selbst als SERVER-Einstiege fuehrt (`page.tsx`, `layout.tsx`,
 * `template.tsx`, `route.ts`) und die Testdateien. Alles Uebrige in diesem Verzeichnis ist
 * per E-V6 Teil von Insel 1 — legt jemand dort eine Server-Hilfsdatei ab, ist dieser Fall
 * rot, und das ist gewollt.
 */
const SERVER_EINSTIEGE = ["page.tsx", "layout.tsx", "template.tsx", "route.ts"];

function inselDateien(): string[] {
  return readdirSync(INSEL_ORDNER)
    .filter((name) => /\.tsx?$/.test(name))
    .filter((name) => !/\.test\.tsx?$/.test(name))
    .filter((name) => !SERVER_EINSTIEGE.includes(name))
    .sort();
}

/** ⛔ Die Sollwerttafel steht NUR auf der rechten Seite — sie ist der Prueffling der Messung. */
const INSEL_SOLL = [
  "FilterSchublade.tsx",
  "GeraeteTabelle.tsx",
  "GeraeteWerkzeugleiste.tsx",
  "NeuGeraetModal.tsx",
  "OrtAbgleich.tsx", // IDA-259: der Abgleich der Lagerorte mit der Fahrzeugverwaltung
  "SpaltenWahl.tsx",
];

/**
 * ⛔ `admin/actions.ts` WIRD ERSETZT, NICHT GELADEN. Die Datei traegt `"use server"` als
 * erste Zeile und zieht ueber `getDb`/`next/headers` den ganzen Serverbaum nach — in einer
 * jsdom-Umgebung ist das weder ladbar noch der Pruefgegenstand. Die Insel importiert sie
 * DIREKT (Bauform-Zulaessigkeitstafel Nr. 6: eine Server Action wird nie als Prop
 * durchgereicht), und genau dieser Import wird hier ersetzt.
 */
/*
 * ⛔ `vi.hoisted`, WEIL `vi.mock` AN DEN DATEIANFANG GEHOBEN WIRD. Ein gewoehnliches
 * `const anlegenMock = vi.fn()` darueber ist zur Ausfuehrungszeit der Fabrik noch nicht
 * initialisiert — gemessen: `ReferenceError: Cannot access 'anlegenMock' before
 * initialization`, und die ganze Datei faellt aus, nicht ein Fall.
 */
const { anlegenMock, nachladenMock, replaceMock, pushMock } = vi.hoisted(() => ({
  anlegenMock: vi.fn(),
  nachladenMock: vi.fn(),
  replaceMock: vi.fn(),
  pushMock: vi.fn(),
}));
vi.mock("../../actions", () => ({
  geraetAnlegenAction: anlegenMock,
  geraeteNachladenAction: nachladenMock,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: pushMock }),
  usePathname: () => "/admin/geraete",
}));

import { act } from "react";
import {
  click,
  clickPortal,
  exists,
  existsPortal,
  mount,
  query,
  queryAll,
  queryPortal,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import { ohneKommentare } from "../../../_lib/quelltextScan";
import {
  SORTIER_SCHLUESSEL,
  SUCHFELDER,
  SUCHFELDER_VORGABE,
  type GeraetZeile,
} from "../../../_lib/lesepfade/geraete";
import { GERAETE_MODI, STATUS_OPTIONEN } from "../../../_lib/geraeteFelder";
import { LEERE_FILTER, type GeraetFilterWerte } from "../../../_lib/suchparameter";
import { VERWALTUNGS_PFADE } from "../../../_lib/routen";
import { aktiveFilterZahl } from "./FilterSchublade";
import { SUCHFELD_ETIKETTEN } from "./GeraeteWerkzeugleiste";
import {
  COLUMN_DEFS,
  GeraeteTabelle,
  SPALTEN_SPEICHER,
  VORGABE_SPALTEN,
  baueSpalten,
  gespeicherteSpalten,
  type GeraeteTabelleProps,
} from "./GeraeteTabelle";

function zeile(teil: Partial<GeraetZeile> = {}): GeraetZeile {
  return {
    id: "g-1",
    issi: "1000001",
    tei: null,
    rufname: "Florian 1",
    opta: null,
    funktion: null,
    geraeteTyp: null,
    status: "Einsatzbereit",
    lagerort: null,
    hersteller: null,
    bedieneinheit: null,
    geraeteFunktionen: null,
    zuordnung: null,
    seriennummer: null,
    ausleihbar: true,
    alamos: false,
    softwareVersion: null,
    updateStand: "unbekannt",
    hatAbweichung: false,
    letztesUpdateText: "—",
    ...teil,
  };
}

function eigenschaften(teil: Partial<GeraeteTabelleProps> = {}): GeraeteTabelleProps {
  return {
    zeilen: [zeile()],
    gesamt: 1,
    naechsterCursor: null,
    sortierung: null,
    filter: LEERE_FILTER,
    suchtext: "",
    suchfelder: [...SUCHFELDER_VORGABE],
    vorschlaege: {
      rufname: [],
      geraeteTyp: [],
      lagerort: [],
      zuordnung: [],
      opta: [],
      funktion: [],
      hersteller: [],
      bedieneinheit: [],
    },
    darfAnlegen: true,
    darfExportieren: true,
    ...teil,
  };
}

beforeEach(() => {
  replaceMock.mockReset();
  pushMock.mockReset();
  anlegenMock.mockReset();
  nachladenMock.mockReset();
  window.localStorage.clear();
});

afterEach(async () => {
  await unmount();
});

describe("radio-Geraeteliste: die Spaltenlogik", () => {
  it("acht Spalten sind vorgewaehlt", () => {
    /*
     * 1:1 aus `deviceColumns.tsx:37-39` (`DEFAULT_VISIBLE_COLUMNS`). ⛔ `toBe(8)` steht
     * AUSSERHALB der Schleife: eine Zusicherung nur INNERHALB waere ueber einer
     * geschrumpften Liste still gruen — dieselbe Fehlerform wie NT11.
     */
    expect(VORGABE_SPALTEN.length, "acht Vorgabespalten (deviceColumns.tsx:37-39)").toBe(8);
    const bekannt = new Set(COLUMN_DEFS.map((d) => d.schluessel));
    for (const schluessel of VORGABE_SPALTEN) {
      expect(bekannt.has(schluessel), `${schluessel} steht in keiner Spaltendefinition`).toBe(true);
    }
    expect(VORGABE_SPALTEN).toEqual([
      "rufname",
      "issi",
      "funktion",
      "geraeteTyp",
      "updateStand",
      "status",
      "lagerort",
      "hatAbweichung",
    ]);
  });

  it("achtzehn Spalten stehen zur Wahl", () => {
    /*
     * 1:1 aus `deviceColumns.tsx:16-35` — ACHTZEHN Definitionen. ⛔ `toBe(18)`, nicht
     * „mindestens": eine verlorene Spalte faellt sonst nirgends auf, weil die Auswahl sie
     * einfach nicht mehr anbietet.
     */
    expect(COLUMN_DEFS.length).toBe(18);
    const schluessel = COLUMN_DEFS.map((d) => d.schluessel);
    expect(new Set(schluessel).size, "ein Spaltenschluessel steht doppelt").toBe(18);
    for (const def of COLUMN_DEFS) {
      expect(def.etikett.length, `${def.schluessel} hat kein Etikett`).toBeGreaterThan(0);
    }
  });

  it("ein unbekannter gespeicherter Spaltenschluessel wird ignoriert", () => {
    /*
     * 1:1 aus `deviceColumns.tsx:41-46`: „Build the antd columns array from the persisted
     * visible-key list, preserving COLUMN_DEFS order. Unknown stored keys are ignored."
     * ⛔ BEIDE HAELFTEN: unbekannt faellt weg UND die Reihenfolge ist die der Definitionen,
     * nicht die der gespeicherten Liste.
     */
    const gebaut = baueSpalten(["gibtsNicht", "issi", "rufname"]);
    expect(gebaut.length, "der unbekannte Schluessel hat eine Spalte erzeugt").toBe(2);
    expect(gebaut.map((s) => s.key)).toEqual(["rufname", "issi"]);
  });

  it("eine unbrauchbare Speicherung faellt auf die Vorgabe zurueck", () => {
    /*
     * `usePersistentState` bleibt fuer die SPALTEN (`DeviceList.tsx:49-51`) — reine
     * Darstellung. ⚠️ Der Speicherschluessel ist ein SUITE-EIGENER: die zwei Anwendungen
     * teilen sich nach dem Schwenk denselben Origin, und ein Fremdname im `localStorage`
     * der Suite waere genau die Kollision, die niemand sucht.
     */
    expect(SPALTEN_SPEICHER.startsWith("iuk-radio-"), "ein Fremdname im localStorage").toBe(true);
    expect(gespeicherteSpalten(null)).toEqual(VORGABE_SPALTEN);
    expect(gespeicherteSpalten("kein json")).toEqual(VORGABE_SPALTEN);
    expect(gespeicherteSpalten('{"a":1}')).toEqual(VORGABE_SPALTEN);
    expect(gespeicherteSpalten('["issi"]')).toEqual(["issi"]);
  });

  it("die Erstspalte faellt auf OPTA, dann Rufname, dann einen Gedankenstrich zurueck", () => {
    /*
     * 1:1 aus `deviceColumns.tsx:17`: `render: (_, d) => d.opta || d.rufname || '—'`.
     * ⛔ ALLE DREI LAGEN, und mit `||` und nicht `??`: beide Spalten sind Freitext
     * (`_db/schema.ts:20`, `:40`), eine LEERE Zeichenkette faellt also weiter.
     */
    const erste = COLUMN_DEFS[0]!;
    expect(erste.schluessel).toBe("rufname");
    const zeichne = erste.spalte.render!;
    const wert = (g: GeraetZeile) => zeichne(undefined, g, 0);
    expect(wert(zeile({ opta: "DRK 1", rufname: "Florian 1" }))).toBe("DRK 1");
    expect(wert(zeile({ opta: "", rufname: "Florian 1" }))).toBe("Florian 1");
    expect(wert(zeile({ opta: null, rufname: null }))).toBe("—");
  });

  it("die sechs sortierbaren Spalten stehen alle in der Sortierliste des Servers", () => {
    /*
     * ⛔ DIE FALLE, DIE `_lib/lesepfade/geraete.ts:266-272` NAMENTLICH BESCHREIBT: schriebe
     * die Flaeche `location` und der Lesepfad `lagerort`, blieben typecheck, lint, build und
     * jeder Test gruen — und die Sortierung taete einfach nichts. Sortierbar sind SECHS
     * (`deviceColumns.tsx:12-15`, gemessen an `sorter: true`): `rufname`, `issi`,
     * `updateStatus`, `status`, `location`, `softwareVersion`.
     */
    const sortierbar = COLUMN_DEFS.filter((d) => d.spalte.sorter).map((d) => d.schluessel);
    expect(sortierbar.length, "sechs sortierbare Spalten (deviceColumns.tsx)").toBe(6);
    expect(sortierbar.sort()).toEqual(
      ["issi", "lagerort", "rufname", "softwareVersion", "status", "updateStand"],
    );
    for (const schluessel of sortierbar) {
      expect(
        SORTIER_SCHLUESSEL.includes(schluessel),
        `${schluessel} kennt der Lesepfad nicht — die Sortierung taete nichts`,
      ).toBe(true);
    }
  });
});

describe("radio-Geraeteliste: Suchfelder, Filterzaehler und Wertelisten", () => {
  it("die zwoelf waehlbaren Suchfelder tragen je ein Etikett", () => {
    /*
     * `SearchFieldPicker.tsx:5-18` fuehrt zwoelf Felder mit Etikett; die SCHLUESSEL kommen
     * in der Suite aus `SUCHFELDER` (`_lib/lesepfade/geraete.ts:224`) und werden hier NICHT
     * zweitgeschrieben. ⛔ Der Fall prueft die Deckung in BEIDE Richtungen: ein Etikett ohne
     * Feld waere ein Haken, der nichts tut, ein Feld ohne Etikett ein leerer Eintrag.
     */
    expect(SUCHFELDER.length).toBe(12);
    expect(SUCHFELDER_VORGABE.length, "sieben Vorgabefelder (deviceRepo.ts:140)").toBe(7);
    expect(Object.keys(SUCHFELD_ETIKETTEN).sort()).toEqual([...SUCHFELDER].sort());
  });

  it("der Filterzaehler stimmt", () => {
    /*
     * ⛔ 1:1 AUS `countActiveFilters` (`DeviceFilterDrawer.tsx:14-24`): `updateStatus` zaehlt
     * EINZELN, die SECHS Listen je als EINS (nicht je Eintrag), und die DREI Schalter je als
     * EINS. Ein Zaehler, der Listeneintraege zaehlte, zeigte bei zwei gewaehlten Standorten
     * eine Zwei — und niemand saehe, dass es ein Filter ist.
     */
    expect(aktiveFilterZahl(LEERE_FILTER)).toBe(0);

    const mit = (teil: Partial<GeraetFilterWerte>) =>
      aktiveFilterZahl({ ...LEERE_FILTER, ...teil });
    expect(mit({ updateStand: "veraltet" })).toBe(1);
    expect(mit({ status: ["Defekt", "Wartung"] }), "zwei Eintraege sind EIN Filter").toBe(1);
    expect(mit({ status: [] }), "die leere Liste zaehlt nicht").toBe(0);
    expect(mit({ ausleihbar: true })).toBe(1);
    expect(mit({ ausleihbar: false }), "der ausgeschaltete Schalter zaehlt nicht").toBe(0);
    expect(
      aktiveFilterZahl({
        updateStand: "veraltet",
        status: ["Defekt"],
        lagerort: ["Lager"],
        geraeteTyp: ["HRT"],
        funktion: ["Fuehrung"],
        hersteller: ["Sepura"],
        geraeteFunktionen: ["TMO"],
        ausleihbar: true,
        alamos: true,
        hatAbweichung: true,
      }),
      "alle zehn Filter gesetzt",
    ).toBe(10);
  });

  it("die fuenf Statusoptionen und die vier Geraetefunktionen stehen in der Reihenfolge des Bestands", () => {
    /*
     * 1:1 aus `radio-admin/shared/src/constants.ts:4` und `:10-16`. ⛔ REIHENFOLGEERHALTEND,
     * nicht sortiert — `GERAETE_MODI` ist zugleich die kanonische AUSGABEreihenfolge der
     * Zelle, und `STATUS_OPTIONEN` die Reihenfolge des Auswahlfeldes.
     *
     * ⛔ BEIDE LIEGEN IN `_lib/geraeteFelder.ts` — dem einen Blattmodul, aus dem eine Insel
     * lesen darf, ohne `drizzle-orm` oder den CSV-Teilbaum mitzunehmen.
     * `_lib/csv/klassifizieren.ts:33` reicht `GERAETE_MODI` fuer seine Alt-Leser weiter.
     */
    expect([...STATUS_OPTIONEN]).toEqual([
      "Einsatzbereit",
      "Defekt",
      "Ausgeliehen",
      "Wartung",
      "Sonstiges",
    ]);
    expect([...GERAETE_MODI]).toEqual(["TMO", "DMO", "REP", "GAT"]);
  });
});

describe("radio-Geraeteliste: die Insel im DOM", () => {
  it("die Spaltenauswahl schaltet eine Spalte an und aus", async () => {
    /*
     * Der Fall, den §5.13 namentlich nennt (`Spec:4864`). ⛔ Gemessen wird der WEG, nicht
     * ein Zustandsobjekt: Haken weg ⇒ die Spalte verschwindet aus der gespeicherten Auswahl,
     * Haken wieder hin ⇒ sie ist zurueck, UND die Reihenfolge der Definitionen bleibt
     * (`deviceColumns.tsx:41-46`) — ein naiver `push` haengte sie hinten an.
     */
    await mount(<GeraeteTabelle {...eigenschaften()} />);
    await click('[data-rolle="radio-spaltenwahl"]');

    const haken = () =>
      queryPortal('[data-rolle="radio-spaltenliste"]').querySelectorAll<HTMLInputElement>(
        'input[type="checkbox"]',
      );
    expect(haken().length, "die Auswahl bietet nicht alle Spalten an").toBe(18);
    expect([...haken()].filter((h) => h.checked).length, "acht sind vorgewaehlt").toBe(8);

    await clickPortal('[data-schluessel="issi"] input[type="checkbox"]');
    expect(gespeicherteSpalten(window.localStorage.getItem(SPALTEN_SPEICHER))).toEqual([
      "rufname",
      "funktion",
      "geraeteTyp",
      "updateStand",
      "status",
      "lagerort",
      "hatAbweichung",
    ]);

    await clickPortal('[data-schluessel="issi"] input[type="checkbox"]');
    expect(
      gespeicherteSpalten(window.localStorage.getItem(SPALTEN_SPEICHER)),
      "die Spalte kam an falscher Stelle zurueck",
    ).toEqual([...VORGABE_SPALTEN]);
  });

  it("ein gesetzter Filter landet in der URL", async () => {
    /*
     * Regime B: die Filter laufen ueber die URL, nicht ueber antds Tabellenzustand
     * (Hausmuster, Vorbild `lagerbuch/.../journal/`). ⛔ Der Fall faehrt den GANZEN Weg —
     * Schublade auf, Schalter an, „Anwenden" — und liest ab, was der Router bekommt.
     * Denselben Fall fuehrt Playwright ein zweites Mal (`Spec:4878`, Fall 2), weil erst der
     * echte Abruf zeigt, dass die Adresszeile auch wirklich neu liest.
     */
    await mount(<GeraeteTabelle {...eigenschaften()} />);
    await click('[data-rolle="radio-filterknopf"]');
    await clickPortal('[data-rolle="radio-filter-ausleihbar"] button');
    await clickPortal('[data-rolle="radio-filter-anwenden"]');

    expect(replaceMock, "der Filter hat die URL nicht geschrieben").toHaveBeenCalledTimes(1);
    const ziel = String(replaceMock.mock.calls[0]![0]);
    expect(ziel.startsWith("/admin/geraete?"), "die AEUSSERE Pfadform fehlt").toBe(true);
    expect(new URLSearchParams(ziel.split("?")[1]).get("ausleihbar")).toBe("1");
  });

  it("laedt beim Scrollen nach — mit Filter, Sortierung und Position der Seite (DRK-335)", async () => {
    /*
     * ⛔ DER NACHSCHLAG BEKOMMT DIE SUCHPARAMETER IN ADRESSZEILEN-FORM (`suchparameterZu`),
     * damit die Action sie mit DERSELBEN Faltung liest wie die Seite. Die Logik des Hooks
     * steht in `_ui/Nachladen.test.tsx`; hier geht es um die Anbindung dieser Insel.
     * ⚠️ Der Fuss steht UNTER `Schmalkarten`, also genau einmal fuer beide Darstellungen.
     */
    let melden: (() => void) | null = null;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(rueckruf: IntersectionObserverCallback) {
          melden = () =>
            rueckruf(
              [{ isIntersecting: true } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
        }
        observe() {}
        disconnect() {}
      },
    );
    nachladenMock.mockResolvedValue({
      ok: true,
      zeilen: [zeile({ id: "g-2", rufname: "Florian 2" })],
      cursor: null,
      gesamt: 2,
    });
    await mount(
      <GeraeteTabelle
        {...eigenschaften({
          gesamt: 2,
          naechsterCursor: { wert: "Florian 1", id: "g-1" },
          sortierung: "rufname:asc",
          suchtext: "Florian",
          filter: { ...LEERE_FILTER, status: ["Einsatzbereit"] },
        })}
      />,
    );
    expect(query('[data-rolle="radio-nachladen-stand"]').textContent).toBe(
      "1 von 2 Geräten geladen – weitere beim Scrollen",
    );

    await act(async () => melden?.());
    await act(async () => {
      await new Promise((fertig) => setTimeout(fertig, 0));
    });

    expect(nachladenMock).toHaveBeenCalledTimes(1);
    const anfrage = nachladenMock.mock.calls[0]![0] as {
      parameter: Record<string, string>;
      cursor: unknown;
    };
    expect(anfrage.cursor).toEqual({ wert: "Florian 1", id: "g-1" });
    // `toEqual`, nicht `toMatchObject`: fiele ein Schluessel heraus, liefe der Nachschlag
    // gegen eine andere Treffermenge — und genau das soll hier auffallen.
    expect(anfrage.parameter).toEqual({
      ...Object.fromEntries(Object.keys(anfrage.parameter).map((k) => [k, ""])),
      q: "Florian",
      sortierung: "rufname:asc",
      status: "Einsatzbereit",
    });
    expect(Object.keys(anfrage.parameter).sort()).toEqual([
      "alamos", "ausleihbar", "funktion", "geraeteFunktionen", "geraeteTyp", "hatAbweichung",
      "hersteller", "lagerort", "q", "seite", "sf", "sortierung", "status", "updateStand",
    ]);
    expect(document.body.textContent).toContain("Florian 2");
    expect(query('[data-rolle="radio-nachladen-stand"]').textContent).toBe("2 Geräte");
    vi.unstubAllGlobals();
  });

  it("der Anlegen-Knopf fehlt, wenn darfAnlegen falsch ist", async () => {
    /*
     * 1:1 aus `DeviceList.tsx:150` (`{isAdmin && (…)}`). ⛔ UND ES IST EINE
     * ANZEIGE-ENTSCHEIDUNG, KEINE SPERRE: die Sperre ist `requireRadioAdmin()` als erste
     * Anweisung von `geraetAnlegenAction` (`admin/actions.ts:459`). Wer diesen Fall fuer den
     * Riegel haelt, hat die Luecke gebaut, gegen die der Riegel steht.
     */
    await mount(<GeraeteTabelle {...eigenschaften({ darfAnlegen: false, darfExportieren: false })} />);
    expect(exists('[data-rolle="radio-geraet-anlegen"]')).toBe(false);
    expect(exists('[data-rolle="radio-geraete-export"]')).toBe(false);
    await unmount();

    await mount(<GeraeteTabelle {...eigenschaften()} />);
    expect(exists('[data-rolle="radio-geraet-anlegen"]')).toBe(true);
    expect(exists('[data-rolle="radio-geraete-export"]')).toBe(true);
  });

  it("der Lifeline-Export ist ein Anker mit download auf eine Route der Routenkarte, nur mit darfExportieren", async () => {
    await mount(<GeraeteTabelle {...eigenschaften({ darfExportieren: false })} />);
    expect(exists('[data-rolle="radio-lifeline-export"]')).toBe(false);
    await unmount();

    await mount(<GeraeteTabelle {...eigenschaften()} />);
    const anker = query('[data-rolle="radio-lifeline-export"]');
    expect(anker.tagName).toBe("A");
    expect(anker.hasAttribute("download")).toBe(true);
    expect(VERWALTUNGS_PFADE).toContain(anker.getAttribute("href"));
  });

  it("die Knoepfe der Werkzeugleiste und die Abweichungsmarke tragen ihre Zeichen", async () => {
    /*
     * ⛔ GEMESSEN WIRD DAS `data-zeichen` IM DOM, NICHT DER IMPORT: `VIkone` stempelt den
     * Namen an das `<svg>` (`_ui/verwaltungIkonen.tsx`), und ein vertauschtes oder
     * weggefallenes Zeichen ist sonst still — `typecheck`, `lint` und `build` sehen von einem
     * falschen Bild auf einem Knopf nichts. Vorbild `lagerbuch/.../GeraeteListe.test.tsx:229`.
     *
     * ⛔ DIE ZUORDNUNG IST DIE DES BESTANDS, NICHT EINE NEUE: `FiFilter` am Filterknopf
     * (`DeviceList.tsx:145`), `FiDownload` am Export (`:152`), `FiPlus` am Anlegen (`:155`),
     * `FiColumns` an der Spaltenwahl (`ColumnPicker.tsx:19`), `FiSliders` an der Suchfeldwahl
     * (`SearchFieldPicker.tsx:36`), `FiAlertTriangle` in der Abweichungsmarke (`:221`).
     *
     * ⚠️ UND DER SUCHFELD-KNOPF TRAEGT KEIN WORT MEHR (1:1 `SearchFieldPicker.tsx:36`) —
     * deshalb steht sein Name im `aria-label`. Ohne diese Haelfte waere der Knopf fuer eine
     * Vorlesehilfe namenlos, und kein anderes Tor saehe es.
     */
    await mount(<GeraeteTabelle {...eigenschaften({ zeilen: [zeile({ hatAbweichung: true })] })} />);

    const zeichenVon = (rolle: string) =>
      query(`[data-rolle="${rolle}"] [data-zeichen]`).getAttribute("data-zeichen");
    expect(zeichenVon("radio-filterknopf")).toBe("filter");
    expect(zeichenVon("radio-geraete-export")).toBe("herunterladen");
    expect(zeichenVon("radio-geraet-anlegen")).toBe("plus");
    expect(zeichenVon("radio-spaltenwahl")).toBe("spalten");
    expect(zeichenVon("radio-suchfeldwahl")).toBe("regler");

    const suchfeldKnopf = query('[data-rolle="radio-suchfeldwahl"]');
    expect(
      (suchfeldKnopf.textContent ?? "").trim(),
      "der Suchfeld-Knopf traegt ein Wort — der Bestand zeigt dort nur das Zeichen",
    ).toBe("");
    expect(
      suchfeldKnopf.getAttribute("aria-label"),
      "ein Knopf ohne Wort UND ohne aria-label ist namenlos",
    ).toBe("Suchfelder");
    expect(
      query('[data-rolle="radio-spaltenwahl"]').getAttribute("aria-label"),
      "der beschriftete Knopf braucht kein zweites Etikett",
    ).toBeNull();

    const warndreieck = query('[data-zeichen="warnung"]');
    expect(
      warndreieck.closest(".ant-tag"),
      "das Warndreieck steht ausserhalb der Marke",
    ).not.toBeNull();
  });

  it("der Filter-Anwenden-Knopf traegt den Haken", async () => {
    /*
     * Der Knopf liegt im Portal der Schublade, nicht im Baum der Insel — deshalb ein eigener
     * Fall statt einer Zeile im Fall darueber. ⛔ „Zuruecksetzen" traegt bewusst KEIN Zeichen
     * (Begruendung in `FilterSchublade.tsx`), und die zweite Zusicherung haelt das fest.
     */
    await mount(<GeraeteTabelle {...eigenschaften()} />);
    await click('[data-rolle="radio-filterknopf"]');
    expect(
      queryPortal('[data-rolle="radio-filter-anwenden"] [data-zeichen]').getAttribute("data-zeichen"),
    ).toBe("haken");
    expect(
      queryPortal('[data-rolle="radio-filter-zuruecksetzen"]').querySelector("[data-zeichen]"),
      "Zuruecksetzen hat ein Zeichen bekommen, ohne dass die Zeichenquelle eines fuehrt",
    ).toBeNull();
  });

  it("der Export-Ausloeser ist ein Anker auf die AEUSSERE Adresse und traegt download", async () => {
    /*
     * ⛔ AUFGABE V22. Bis der Handler stand, sicherte diese Datei nur zu, dass der Knopf DA
     * ist (`GeraeteTabelle.test.tsx`, Fall „der Anlegen-Knopf fehlt …"). Drei Mutationen
     * waren damit gemessen 0 rot — sie sind als Sonden S-V22e, S-V22f und S-V22g in
     * `.superpowers/sdd/planteil4/BERICHT-V22.md` protokolliert:
     *
     *   `href` entfernt      — der Knopf rendert, laedt aber nichts herunter
     *   `download` entfernt  — der Browser NAVIGIERT auf die CSV, statt sie zu speichern
     *   `href` auf die INNERE Form `/m/radio/admin/geraete/export`
     *
     * ⛔ DIE DRITTE IST DIE TEUERSTE UND GEMESSEN BELEGT (`_lib/nav.test.ts:135-150`): ein
     * innerer Pfad fuehrt auf dem Verwaltungshost auf eine doppelte Modulstrecke — 404, und
     * typecheck, lint und build bleiben gruen. Dieselbe Zusage traegt der Fall „jede Zeile
     * fuehrt auf die AEUSSERE Detailadresse" fuer die Zeilenlinks.
     *
     * ⛔ 1:1 EIN ANKER, KEIN KNOPF MIT `onClick` (`DeviceList.tsx:104-111`): der Bestand
     * baut einen „programmatic same-origin GET anchor", weil nur er das Sitzungs-Cookie
     * mitfuehrt und `download` dem Browser das Speichern statt des Navigierens nahelegt.
     * antds `Button` rendert bei gesetztem `href` ein `<a>` und reicht die uebrigen
     * Eigenschaften daran durch (`node_modules/antd/es/button/button.js:281-293`) — deshalb
     * greift dieser Fall auf `tagName`, nicht nur auf das Attribut.
     *
     * ⛔ UND DER PFAD WIRD GEGEN DIE ROUTENKARTE GEHALTEN (`_lib/routen.ts:66`): eine
     * umbenannte Route ohne nachgezogenen Ausloeser waere sonst ein stiller 404.
     */
    await mount(<GeraeteTabelle {...eigenschaften()} />);
    const anker = query('[data-rolle="radio-geraete-export"]');
    expect(anker.tagName, "der Ausloeser ist kein Anker — ein Knopf laedt nichts herunter").toBe(
      "A",
    );
    expect(anker.getAttribute("href")).toBe(EXPORT_PFAD);
    expect(
      VERWALTUNGS_PFADE.includes(EXPORT_PFAD),
      "die Routenkarte kennt den Export-Pfad nicht mehr",
    ).toBe(true);
    expect(
      anker.hasAttribute("download"),
      "ohne download NAVIGIERT der Browser auf die CSV, statt sie zu speichern",
    ).toBe(true);
  });

  it("jede Zeile fuehrt auf die AEUSSERE Detailadresse", async () => {
    /*
     * ⛔ DIE AEUSSERE FORM `/admin/geraete/<id>`, nicht die innere `/m/radio/...`. Der
     * Grund steht gemessen in `_lib/nav.test.ts:135-150`: ein `href="/m/radio/..."` fuehrte
     * auf dem Verwaltungshost auf `/m/radio/m/radio/...` — 404, und typecheck wie lint
     * bleiben gruen. Dieselbe Zusage traegt `admin/(arbeit)/page.tsx` fuer die Uebersicht.
     */
    /*
     * ⛔ UEBER `ohneKommentare` (`_lib/quelltextScan.ts`), NICHT UEBER DEN ROHTEXT: der
     * Kopfkommentar dieser Insel NENNT die innere Form, um zu erklaeren, warum sie falsch
     * ist. Ein Scan ueber den rohen Text waere genau an dieser Begruendung rot, und die
     * naheliegende „Reparatur" waere, sie zu loeschen — dieselbe Falle, die
     * `riegel.test.ts:183-191` beschreibt.
     */
    /*
     * ⛔ ZWEIMAL, NICHT „IRGENDWO" — UND DAS IST DIE TRAGENDE HAELFTE DIESES FALLES. Die
     * Zieladresse steht an ZWEI Stellen: `onRow` am Tabellenzweig (`GeraeteTabelle.tsx`, dort `onRow`)
     * und `onClick` an der Karte des mobilen Zweigs (dort `karte`). Ein `toMatch` allein fand den
     * mobilen Treffer und blieb gruen, wenn der GANZE `onRow`-Block verschwand — gemessen in
     * der Schlusspruefung (`.superpowers/sdd/planteil4/REVIEW-V13.md:98`, Fund W2: Block
     * entfernt, `Test Files 59 passed (59)` · `Tests 802 passed | 5 todo (807)`, 0 rot).
     * ⚠️ Seit DRK-472 misst der Block „die breite Darstellung" den Klick auf eine echte
     * Tabellenzeile auch am DOM. Der Scan bleibt: er zaehlt BEIDE Stellen, die DOM-Probe nur
     * die eine, auf die sie klickt (die Karte hat keinen Zeilenklick-Fall).
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_TABELLE, "utf8"));
    expect(quelle, "eine innere Pfadform in der Insel").not.toMatch(/["'`]\/m\/radio\//);
    // Seit IDA-383 steht die Adresse einmal (`aktenPfad`); Zeile, Zeilenlink und Karte lesen sie.
    expect(
      (quelle.match(/\/admin\/geraete\/\$\{/g) ?? []).length,
      "die Detailadresse steht mehr als einmal ausgeschrieben",
    ).toBe(1);
    expect(
      (quelle.match(/aktenPfad\(zeile\.id\)/g) ?? []).length,
      "die Akte ist nicht von Zeile, Zeilenlink UND Karte erreichbar",
    ).toBe(3);
    expect(quelle, "der Tabellenzweig traegt kein onRow mehr").toMatch(/onRow=\{/);
  });
});

/**
 * DER ANLEGEN-DIALOG (`NeuGeraetModal.tsx`) — nachgetragen in Fix-Runde 1 zu V13.
 *
 * ⛔ ER WAR VOLLSTAENDIG UNBEWACHT, und zwei Sonden der Schlusspruefung haben es gemessen
 * (`.superpowers/sdd/planteil4/REVIEW-V13.md:97`, Fund W1): den ISSI-Pflichtfeldriegel
 * entfernt → `Test Files 59 passed (59)` · `Tests 802 passed | 5 todo (807)`, **0 rot**; den
 * Aufruf von `geraetAnlegenAction` durch ein festes `{ ok: true }` ersetzt → dieselbe Ausgabe,
 * **0 rot**. `anlegenMock` wurde aufgesetzt und nie ausgewertet.
 *
 * ⛔ DIE ABFRAGEN LAUFEN UEBER `queryPortal`: antds `Modal` rendert durch ein PORTAL an
 * `document.body` (`@/app/m/qr/_lib/test-dom:174-186`) — der Dialog ist ein GESCHWISTER des
 * Mount-Wirts, `query()` faende ihn nie. Dieselbe Bauform wie `_ui/RueckgabeDialog.test.tsx:23-25`.
 */
const ANLEGEN_KNOPF = '[data-rolle="radio-geraet-anlegen"]';
const NEU_ISSI = '[data-rolle="radio-neu-issi"]';
const NEU_FEHLER = '[data-rolle="radio-neu-fehler"]';

/**
 * `fill` aus dem Harness sucht im WIRT (`test-dom:109-112`) und findet im Portal nichts.
 * ⛔ KEIN ZWEITES HARNESS: dieser Helfer ist zeichengleich zu `test-dom:139-147`, nur mit
 * `queryPortal` — dasselbe Vorgehen wie `_ui/RueckgabeDialog.test.tsx:88-100`.
 */
async function fuellePortal(selektor: string, wert: string): Promise<void> {
  const feld = queryPortal<HTMLInputElement>(selektor);
  const setzer = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(feld), "value")?.set;
  if (!setzer) throw new Error(`Kein value-Setter am Prototyp von ${feld.tagName}`);
  await act(async () => {
    setzer.call(feld, wert);
    feld.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/**
 * Der Bestaetigungsknopf des Dialogs — ⛔ UEBER SEINEN TEXT UND NICHT UEBER `.ant-btn-primary`.
 * Die Werkzeugleiste traegt selbst einen `type="primary"`-Knopf („Gerät anlegen"), und
 * `queryPortal` sucht ueber `document.body`, also ueber Wirt UND Portal: eine Abfrage auf
 * `.ant-btn-primary` fände den Ausloeser statt der Bestaetigung.
 */
function bestaetigen(): HTMLElement {
  const fuss = queryPortal(".ant-modal-footer");
  const knopf = Array.from(fuss.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === "Anlegen",
  );
  if (!knopf) throw new Error("Kein Knopf „Anlegen“ im Dialogfuss");
  return knopf;
}

async function oeffneDialog(): Promise<void> {
  await mount(<GeraeteTabelle {...eigenschaften()} />);
  expect(existsPortal(NEU_ISSI), "der Dialog haengt schon vor dem Klick").toBe(false);
  await click(ANLEGEN_KNOPF);
}

async function bestaetige(): Promise<void> {
  const knopf = bestaetigen();
  await act(async () => {
    knopf.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  // Der zweite Durchlauf loest das Versprechen der Action auf, bevor abgelesen wird.
  await act(async () => {});
}

describe("radio-Geraeteliste: der Anlegen-Dialog", () => {
  it("geht erst auf Klick auf und traegt genau das eine Pflichtfeld", async () => {
    /*
     * ⛔ „GENAU EINS" IST DER WAECHTER UEBER ⬜ V13-L1, NICHT EINE ZUSAGE UEBER DEN BESTAND.
     * Der Bestand fuehrt hier zwanzig benannte Felder (`DeviceFields.tsx`, 21 gerenderte
     * `Form.Item`); die Suite fuehrt in V13 nur die ISSI — benannte Abweichung A4, und die
     * Datei hat heute KEINEN Eigentuemer (`briefs/V14.md:3-5` fuehrt sie nicht).
     * ⛔ Wer den Feldsatz nachtraegt, macht diesen Fall rot — und genau das soll er tun: eine
     * Datei ohne Eigentuemer UND ohne Test ist die, die still veraltet.
     */
    await oeffneDialog();
    /* `.ant-modal-body` und nicht der ganze Dialog: der Rumpf ohne Kopf und Fuss ist der
       Feldsatz (`@rc-component/dialog/es/Dialog/Content/Panel.js:105`). */
    const rumpf = queryPortal(".ant-modal-body");
    expect(rumpf.querySelectorAll("input").length, "⬜ V13-L1: der Feldsatz ist gewachsen").toBe(1);
    expect(existsPortal(NEU_ISSI), "das ISSI-Feld fehlt").toBe(true);
    expect(existsPortal(NEU_FEHLER), "ein Fehler steht schon vor der ersten Eingabe").toBe(false);
  });

  it("meldet die fehlende ISSI und ruft die Action NICHT", async () => {
    /*
     * ⛔ DAS EINZIGE PFLICHTFELD DES BESTANDS (`DeviceFields.tsx:64`, `shared/src/schemas.ts:52`
     * — `issi: z.string().min(1)`), und der Text ist zeichengleich seiner.
     * ⛔ BEIDE HAELFTEN SIND TRAGEND: der Text erscheint UND die Action bleibt ungerufen. Ohne
     * die zweite Haelfte waere ein Riegel gruen, der die Meldung zeigt und trotzdem schreibt.
     * ⛔ UND DER LEERRAUM-FALL GEHOERT DAZU: der Riegel prueft `issi.trim()`
     * (`NeuGeraetModal.tsx:66-71`) — ein Blindtext aus drei Leerzeichen ist keine ISSI.
     */
    await oeffneDialog();
    await bestaetige();

    expect(queryPortal(NEU_FEHLER).textContent).toBe("Gib die ISSI ein.");
    expect(queryPortal(NEU_ISSI).getAttribute("aria-invalid")).toBe("true");
    expect(anlegenMock, "die Action lief trotz leerer ISSI").not.toHaveBeenCalled();

    await fuellePortal(NEU_ISSI, "   ");
    expect(existsPortal(NEU_FEHLER), "die Marke bleibt beim Tippen stehen").toBe(false);
    await bestaetige();
    expect(queryPortal(NEU_FEHLER).textContent).toBe("Gib die ISSI ein.");
    expect(anlegenMock, "drei Leerzeichen sind durchgegangen").not.toHaveBeenCalled();
  });

  it("ruft die Action mit der GETRIMMTEN ISSI und schliesst danach", async () => {
    /*
     * ⛔ DIE ACTION WIRD DIREKT IMPORTIERT, NICHT ALS PROP GEREICHT (Bauform-Tafel Nr. 6) —
     * deshalb ist `../../actions` hier das Mock-Ziel und nicht eine Eigenschaft der Insel.
     * ⛔ GETRIMMT: `NeuGeraetModal.tsx:66` schickt `issi.trim()`. Eine ISSI mit Leerraum am
     * Rand waere in der Datenbank ein zweites, unauffindbares Geraet — die Spalte traegt einen
     * `unique`-Riegel, und „1000042 " verletzt ihn nicht.
     */
    anlegenMock.mockResolvedValue({ ok: true, id: "g-9" });
    await oeffneDialog();

    await fuellePortal(NEU_ISSI, "  1000042  ");
    await bestaetige();

    expect(anlegenMock).toHaveBeenCalledTimes(1);
    expect(anlegenMock).toHaveBeenCalledWith({ issi: "1000042" });
    expect(existsPortal(NEU_ISSI), "der Dialog blieb nach dem Erfolg offen").toBe(false);
  });

  it("zeigt bei ok:false den Satz DER ACTION und bleibt offen", async () => {
    /*
     * ⛔ DER TEXT KOMMT AUS DER ACTION (`admin/actions.ts:143-144`), NICHT AUS EINER ZWEITEN
     * LISTE IM DIALOG. Deshalb steht hier ein Satz, den der Dialog selbst nirgends kennt —
     * und ausdruecklich NICHT „ISSI ist erforderlich": sonst koennte der Fall auch dann gruen
     * sein, wenn er in Wahrheit den Pflichtfeldzweig gemessen hat.
     * ⛔ OFFEN BLEIBEN IST DIE ZWEITE HAELFTE: `aufSchliessen` laeuft nur im `ok`-Zweig
     * (`NeuGeraetModal.tsx:76-79`). Ein Dialog, der bei einem Fehler schliesst, wirft die
     * Eingabe weg — dieselbe Feinheit, die `_ui/RueckgabeDialog.test.tsx` fuer die Rueckgabe
     * fuehrt.
     */
    anlegenMock.mockResolvedValue({ ok: false, fehler: "Diese ISSI ist schon bei einem anderen Gerät eingetragen." });
    await oeffneDialog();

    await fuellePortal(NEU_ISSI, "1000042");
    await bestaetige();

    expect(anlegenMock).toHaveBeenCalledTimes(1);
    expect(queryPortal(NEU_FEHLER).textContent).toBe("Diese ISSI ist schon bei einem anderen Gerät eingetragen.");
    expect(existsPortal(NEU_ISSI), "der Dialog schloss trotz Fehler").toBe(true);
  });
});

describe("radio-Geraeteliste: die Bauform der Insel", () => {
  it("die fuenf Dateien der Insel tragen use client als erste Zeile", () => {
    /*
     * ⛔ FALLE 1 UND FALLE 9 ZUGLEICH (Bauform-Zulaessigkeitstafel Nr. 1, 3 und 5): die
     * Insel fuehrt `render`-Funktionen, `karte` fuer `Schmalkarten`, `Input.Search` und
     * `Space.Compact`. Fehlte die Direktive an EINER der fuenf, waere es HTTP 500 beim
     * ersten Abruf — und typecheck, lint und build saehen nichts.
     *
     * ⛔ DIE MENGE WIRD GEFUNDEN, NICHT AUFGEZAEHLT (R-V11-1, siehe `inselDateien`): eine
     * sechste Datei ohne Direktive war fuer die alte Literal-Liste unsichtbar — gemessen,
     * `.superpowers/sdd/planteil4/REVIEW-V13.md:101`.
     */
    const gefunden = inselDateien();
    expect(gefunden, "eine Datei ist dazugekommen oder verschwunden").toEqual(INSEL_SOLL);
    for (const datei of gefunden) {
      const quelle = readFileSync(`${INSEL_ORDNER}/${datei}`, "utf8");
      expect(quelle.trimStart().split("\n")[0]!.trim(), `${datei}: keine Direktive`).toMatch(
        /^["']use client["'];?$/,
      );
    }
  });

  it("keine Datei der Insel zieht _db/ oder drizzle-orm in den Browser", () => {
    /*
     * ⛔ DER FEHLER, DEN DIESER FALL FAENGT, WAR IN V13 EINMAL GEBAUT — und alle fuenf Tore
     * blieben gruen. `GeraeteWerkzeugleiste.tsx` las `SUCHFELDER` aus
     * `_lib/lesepfade/geraete.ts`, und jene Datei importiert `drizzle-orm` und `_db/schema`
     * als WERTE. Schlimmer noch: `SUCHFELDER` entstand dort aus `Object.keys(...)` ueber die
     * SPALTENOBJEKTE — es ist also nicht wegoptimierbar, die Tabellendefinitionen MUESSEN im
     * Browser laufen, damit die Liste entsteht. Die Regel steht im Modul woertlich
     * (`_lib/csv/klassifizieren.ts:6-9`): „ein Wertimport aus `_db/` zoege Drizzle und
     * `better-sqlite3` ins Browser-Bundle, und weder `typecheck` noch `lint` noch `build`
     * saehen es." Genau deshalb ein Quelltext-Scan und kein Verhaltenstest.
     *
     * ⛔ ER FOLGT DEM IMPORTGRAPHEN, ER LIEST NICHT NUR DIE FUENF DATEIEN. Der Fund lag eine
     * Ebene tiefer (Insel -> `_lib/suchparameter.ts` -> `_lib/lesepfade/geraete.ts`); ein Scan
     * ueber die Dateiliste allein haette ihn nicht gesehen. Dieselbe Lehre wie Ruling R-V11-3
     * („Ein Gegen-`grep` mit Dateiliste prueft die Liste, nicht die Klasse").
     *
     * ⛔ `import type` ZAEHLT NICHT — es verschwindet zur Laufzeit. Das ist der Unterschied
     * zwischen `import type { GeraetZeile } from "…/lesepfade/geraete"` (erlaubt, und die
     * Insel tut es) und einem Wertimport derselben Datei (verboten).
     *
     * ⚠️ UND ER IST DIE UNTERGRENZE, NICHT DER BEWEIS. Drei benannte Grenzen: er sieht keine
     * DYNAMISCHEN Importe; er sieht keinen Nicht-Relativpfad ausser den vier verbotenen
     * Namen; und sein Muster verlangt ein `from`, ein blosser Seiteneffekt-Import
     * (`import "./x";`) ist ihm unsichtbar. Was das Bundle wirklich enthaelt, zeigt erst
     * `pnpm build` (V23).
     */
    /*
     * ⛔ AUCH DIE WURZELMENGE WIRD GEFUNDEN (R-V11-1, siehe `inselDateien`). Der Walker folgte
     * dem Graphen bereits richtig, seine EINSTIEGE waren aber handgepflegt: eine sechste Datei
     * mit einem Wertimport aus `_db/schema` blieb ihm unsichtbar
     * (`.superpowers/sdd/planteil4/REVIEW-V13.md:101`, Fund M2, gemessen).
     */
    const gefunden = inselDateien();
    expect(gefunden, "eine Datei ist dazugekommen oder verschwunden").toEqual(INSEL_SOLL);
    const WURZELN = gefunden.map((datei) => `${INSEL_ORDNER}/${datei}`);

    /** Ein `import`/`export … from` mit seiner Typ-Markierung und seinem Modulpfad. */
    const BEZUG = /\b(?:import|export)\s+(type\s+)?([^;]*?)\s*from\s*["']([^"']+)["']/g;

    function aufloesen(vonDatei: string, spezifizierer: string): string | null {
      if (!spezifizierer.startsWith(".")) return null;
      /*
       * ⛔ NORMALISIERT, SONST BESUCHT DER WALKER DASSELBE MODUL MEHRFACH: `./FilterSchublade`
       * und `././FilterSchublade` sind verschiedene Zeichenketten und derselbe Pfad. Gemessen
       * ohne `normalize`: 33 „Module" statt 10 — und bei einem Importzyklus liefe die
       * Schleife gar nicht mehr aus, weil jeder Umlauf ein weiteres `./` anhaengte.
       */
      const basis = normalize(join(dirname(vonDatei), spezifizierer));
      for (const kandidat of [`${basis}.ts`, `${basis}.tsx`, join(basis, "index.ts")]) {
        if (existsSync(kandidat)) return kandidat;
      }
      return null;
    }

    const gesehen = new Set<string>(WURZELN);
    const offen = [...WURZELN];
    const verstoesse: string[] = [];

    /*
     * ⛔ AN EINER `"use server"`-DATEI ENDET DER GRAPH, UND DAS IST KEINE AUSNAHME, SONDERN DIE
     * GRENZE SELBST. Eine Server Action wird nie in das Client-Bundle kopiert — Next ersetzt
     * den Import durch eine Referenz; genau deshalb duerfen Actions als einzige ueber die
     * Grenze (Bauform-Zulaessigkeitstafel Nr. 6, `Spec:4495-4497`). Ohne diese Zeile waere der
     * Fall rot-by-construction, sobald eine Insel eine Action ruft — und der naheliegende
     * Gruen-Fix waere, den Aufruf zu entfernen. Gemessen: `admin/actions.ts` und ueber sie
     * `_lib/zugang.ts` erzeugten sechs Scheinfunde.
     */
    const istServerModul = (datei: string): boolean =>
      /^["']use server["'];?$/.test(readFileSync(datei, "utf8").trimStart().split("\n")[0]!.trim());

    while (offen.length > 0) {
      const datei = offen.pop()!;
      if (istServerModul(datei)) continue;
      const quelle = ohneKommentare(readFileSync(datei, "utf8"));
      for (const treffer of quelle.matchAll(BEZUG)) {
        const nurTyp = treffer[1] !== undefined;
        const spezifizierer = treffer[3]!;
        if (nurTyp) continue;
        /*
         * ⛔ VIER NAMEN, NICHT ZWEI. `drizzle-orm` und `_db/` sind der gemessene Fall;
         * `node:*` und `better-sqlite3` sind DIESELBE Klasse und heute nur durch eine
         * handgepflegte Trennung fern (`_lib/csv/klassifizieren.ts:6-9`: „Aus demselben Grund
         * importiert diese Datei NICHTS aus `_lib/csv/einlesen.ts` — dort laufen die
         * Node-Bausteine"). Der Insel-Graph erreicht `csv/klassifizieren.ts` seit V13; eine
         * handgepflegte Trennung im Innern eines findenden Walkers ist genau die Blindstelle
         * aus Ruling R-V11-3.
         * ⛔ `next/headers` KAM IN DER SCHLUSSPRUEFUNG ZU V16 DAZU (Fund 4) — gemessen: als
         * Wertimport in eine Insel gesetzt, blieb jeder Scan gruen. ⚠️ `server-only` steht
         * bewusst NICHT hier: seine kanonische Form ist `import "server-only";` ohne `from`,
         * und `BEZUG` oben faende sie nie. Die Zusammenlegung der beiden Insel-Walker zu EINER
         * Stelle bleibt ⬜ **V-L9** (Eigentuemer: Planhalter).
         */
        if (/^(?:drizzle-orm|node:|better-sqlite3|next\/headers)(?:\/|$)|^node:/.test(spezifizierer)) {
          verstoesse.push(`${datei}: Wertimport von ${spezifizierer}`);
          continue;
        }
        const ziel = aufloesen(datei, spezifizierer);
        if (ziel === null) continue;
        if (/[/\\]_db[/\\]/.test(ziel)) {
          verstoesse.push(`${datei}: Wertimport aus _db/ (${spezifizierer})`);
          continue;
        }
        if (!gesehen.has(ziel)) {
          gesehen.add(ziel);
          offen.push(ziel);
        }
      }
    }

    /*
     * ⛔ DIE UNTERGRENZE DES WALKERS (Ruling R-V11-1, Auflage 1): ohne sie waere `toEqual([])`
     * ueber einer Menge von fuenf Wurzeln gruen, auch wenn die Aufloesung gar nichts findet.
     * Gemessen am 2026-08-25 mit DIESEM Walker: **8** Module — die fuenf Wurzeln,
     * `_lib/geraeteFelder.ts`, `_lib/suchparameter.ts` und `admin/actions.ts` als Graphgrenze.
     * ⚠️ Es waren 12, solange die Filterschublade `GERAETE_MODI` aus
     * `_lib/csv/klassifizieren.ts` las und damit den ganzen CSV-Teilbaum (`geraeteDiff`,
     * `rollen`, `csv/spalten`) mitzog; der Umzug ins Blattmodul hat vier Module aus dem
     * Client-Graphen genommen. Die Untergrenze ist bewusst KEINE exakte Zahl — sie belegt nur,
     * dass der Graph ueber die fuenf Wurzeln hinaus gelaufen ist.
     */
    expect(gesehen.size, "der Walker ist dem Importgraphen nicht gefolgt").toBeGreaterThanOrEqual(7);
    expect(verstoesse).toEqual([]);
  });

  it("die Seite traegt force-dynamic und den Riegel der Verwaltungs-Stufe", () => {
    /*
     * `export const dynamic = "force-dynamic"` (`Spec:4644-4645`, Vorbild
     * `lagerbuch/verwaltung/(arbeit)/journal/page.tsx:24`) — ohne sie liesse Next die Seite
     * mit ihren Suchparametern in den Vollstatik-Zweig fallen, und die Filter zeigten den
     * Stand des Bauzeitpunkts.
     *
     * ⛔ UND DER RIEGEL IST DIE VERWALTUNGS-STUFE (`Spec:4370`), nicht die Admin-Stufe: die
     * Geraeteliste ist eine der sieben Flaechen, die auch eine Updater-Person sieht
     * (`Spec:4444-4454`). `riegel.test.ts` faengt eine faelschlich ANGEHOBENE Seite im
     * `(arbeit)`-Zweig strukturell nicht — die ODER-Klausel dort laesst beide Namen zu.
     */
    /* ⛔ Ueber `ohneKommentare`, aus demselben Grund wie oben: der Kopfkommentar der Seite
       nennt beide Riegelnamen, um die Stufenwahl zu begruenden. */
    const quelle = ohneKommentare(readFileSync(QUELLE_SEITE, "utf8"));
    expect(quelle).toMatch(/export const dynamic = "force-dynamic";/);
    expect(quelle).toMatch(/await requireRadioVerwaltung\(\)/);
    expect(quelle, "auf die Admin-Stufe angehoben — jede Updater-Person bekaeme 404")
      .not.toMatch(/\brequireRadioAdmin\s*\(/);
  });

  it("die Seite reicht KEINE Funktion und KEIN Date ueber die Grenze", () => {
    /*
     * Bauform-Zulaessigkeitstafel Nr. 6 und 7 (`Spec:4495-4497`, `Spec:4536-4539`): ueber die
     * Insel-Grenze gehen nur serialisierbare, VORFORMATIERTE Werte. Eine Server Action wird
     * DIREKT importiert (`NeuGeraetModal.tsx`), nie durchgereicht.
     * ⚠️ Der Scan ist die Untergrenze, nicht der Beweis — den fuehrt der echte Abruf (V23).
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_SEITE, "utf8"));
    expect(quelle, "eine Action als Prop").not.toMatch(/=\{[a-zA-Z]*Action\}/);
    expect(quelle, "ein Date ueber die Grenze").not.toMatch(/=\{new Date\(/);
  });
});

/**
 * DIE BREITE DARSTELLUNG, AM GERENDERTEN MARKUP (DRK-472).
 *
 * Bis DRK-451 entschied `Grid.useBreakpoint()`, welche Darstellung entsteht, und jsdom meldete
 * dort immer „schmal": die Tabelle entstand in dieser Datei NIE, und die Spaltenlogik war nur
 * rein an `COLUMN_DEFS`/`baueSpalten` geprueft. Seit die Umschaltung CSS ist, steht die Tabelle
 * mit im Baum — gemessen wurde sie trotzdem nicht. Diese Faelle tun es, nach dem Vorbild der
 * Ausleihenliste (`ausleihen/AusleihenTabelle.test.tsx`, Block „die breite Darstellung").
 *
 * ⛔ JEDER GRIFF IST AUF `[data-rolle="breitansicht"]` EINGERAHMT: die Karte traegt dieselbe
 * `Tag`-Marke und denselben Namen, ohne Rahmen zaehlte ein Fall die Darstellungen statt der
 * Zeilen.
 *
 * ⚠️ WELCHE DER BEIDEN SICHTBAR IST, SAGT JSDOM NICHT — es wertet keine Media Query aus. Das
 * belegt der Playwright-Fall „DRK-472: /admin/geraete schaltet per CSS" in
 * `e2e/radio-verwaltung.spec.ts`, bei 1280 und bei 390.
 */
const BREIT = '[data-rolle="breitansicht"]';

/** Die Texte der Kopfzellen der breiten Darstellung, in ihrer Reihenfolge. */
const kopf = () => queryAll(`${BREIT} thead th`).map((th) => (th.textContent ?? "").trim());

describe("radio-Geraeteliste: die breite Darstellung (DRK-472)", () => {
  it("die Tabelle steht neben der Kartenliste im Baum, mit den acht Vorgabekoepfen", async () => {
    await mount(<GeraeteTabelle {...eigenschaften()} />);

    expect(queryAll(`${BREIT} table`).length, "die breite Darstellung traegt keine Tabelle").toBe(1);
    expect(queryAll('[data-rolle="schmalkarten"]').length, "die Kartenliste fehlt").toBe(1);
    /*
     * ⛔ `toEqual` AUF DEN GERENDERTEN KOPF, NICHT AUF `VORGABE_SPALTEN`: der Fall „acht Spalten
     * sind vorgewaehlt" haelt die Schluessel, dieser haelt, dass `baueSpalten` und die
     * `Datentabelle` daraus auch diese Koepfe in dieser Reihenfolge machen. ⚠️ Die Abweichungs-
     * spalte heisst im Kopf „Abweichung", nur in der Spaltenwahl „⚠ Abweichung".
     */
    expect(kopf()).toEqual([
      "OPTA / Rufname",
      "ISSI",
      "Funktion",
      "Gerät",
      "Update-Stand",
      "Status",
      "Lagerort",
      "Abweichung",
    ]);
  });

  it("jedes Geraet ist eine Tabellenzeile, und ihre Zellen kommen aus den render-Funktionen", async () => {
    /*
     * ⛔ ZWEI GEGENSAETZLICHE ZEILEN: eine voll besetzte mit Abweichung und eine, in der jeder
     * Rueckfall greift. Ein vertauschter Zweig in der Erstspalte, ein verlorener Gedankenstrich
     * in `text` oder eine Abweichungsmarke, die auch bei `false` steht, dreht hier je eine Zelle.
     * ⛔ Die LEERE Zeichenkette in `rufname` und `funktion` haelt das `||` statt `??` fest.
     * ⚠️ „Lagerort" und „Status" haben KEIN `render` (1:1 `deviceColumns.tsx`) — ein leerer
     * Lagerort bleibt deshalb leer und wird nicht zum Gedankenstrich.
     */
    await mount(
      <GeraeteTabelle
        {...eigenschaften({
          zeilen: [
            zeile({
              opta: "DRK 1",
              funktion: "Führung",
              geraeteTyp: "MTP3550",
              updateStand: "veraltet",
              lagerort: "Lager",
              hatAbweichung: true,
            }),
            zeile({ id: "g-2", issi: "1000002", rufname: "", funktion: "", status: "Defekt" }),
          ],
          gesamt: 2,
        })}
      />,
    );

    expect(queryAll(`${BREIT} tr[data-row-key]`).map((tr) => tr.getAttribute("data-row-key")))
      .toEqual(["g-1", "g-2"]);
    const zellen = (id: string) =>
      queryAll(`${BREIT} tr[data-row-key="${id}"] td`).map((td) => (td.textContent ?? "").trim());
    expect(zellen("g-1")).toEqual([
      "DRK 1",
      "1000001",
      "Führung",
      "MTP3550",
      "Veraltet",
      "Einsatzbereit",
      "Lager",
      "Abweichung",
    ]);
    expect(zellen("g-2")).toEqual(["—", "1000002", "—", "—", "Unbekannt", "Defekt", "", ""]);
  });

  it("eine gespeicherte Spaltenauswahl formt den gerenderten Kopf, und die Spaltenwahl auch", async () => {
    /*
     * ⛔ DER WEG BIS IN DEN KOPF, NICHT NUR BIS IN DEN SPEICHER: der Fall „die Spaltenauswahl
     * schaltet eine Spalte an und aus" liest `localStorage`, `baueSpalten` wird oben rein
     * geprueft. Ob die Insel die Auswahl auch ANWENDET (`useSyncExternalStore`, `ZUHOERER`),
     * sah bisher niemand. Die gespeicherte Liste ist absichtlich verdreht und traegt einen
     * unbekannten Schluessel — der Kopf folgt der Reihenfolge der Definitionen.
     */
    window.localStorage.setItem(
      SPALTEN_SPEICHER,
      JSON.stringify(["softwareVersion", "gibtsNicht", "issi", "rufname"]),
    );
    await mount(<GeraeteTabelle {...eigenschaften()} />);
    expect(kopf()).toEqual(["OPTA / Rufname", "ISSI", "Letztes Update"]);

    await click('[data-rolle="radio-spaltenwahl"]');
    await clickPortal('[data-schluessel="issi"] input[type="checkbox"]');
    expect(kopf(), "die Spaltenwahl hat den Kopf nicht erreicht").toEqual([
      "OPTA / Rufname",
      "Letztes Update",
    ]);
  });

  it("die Sortierung aus der Adresszeile steht als Pfeil an genau einem Kopf", async () => {
    /*
     * ⛔ `sortOrder` WIRD AUS DER PROP ABGELEITET (`spaltenSortierung`), NICHT VON ANTD
     * GEMERKT: sonst zeigte der Kopf nach „zurueck" im Browser die alte Richtung. antd stempelt
     * die Richtung als `aria-sort` an die Kopfzelle.
     */
    await mount(<GeraeteTabelle {...eigenschaften({ sortierung: "issi:desc" })} />);
    const sortiert = queryAll(`${BREIT} thead th[aria-sort]`);
    expect(sortiert.map((th) => (th.textContent ?? "").trim())).toEqual(["ISSI"]);
    expect(sortiert[0]!.getAttribute("aria-sort")).toBe("descending");
  });

  it("ein Klick auf eine Tabellenzeile fuehrt auf die AEUSSERE Detailadresse", async () => {
    /*
     * ⛔ DIE DOM-HAELFTE ZUM QUELLTEXT-SCAN „jede Zeile fuehrt auf die AEUSSERE Detailadresse":
     * der zaehlt beide Stellen, dieser Fall belegt, dass `onRow` an der ECHTEN Zeile haengt.
     */
    await mount(<GeraeteTabelle {...eigenschaften()} />);
    await click(`${BREIT} tr[data-row-key="g-1"]`);
    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith("/admin/geraete/g-1");
  });

  it("die Tabelle blaettert nicht selbst — am DOM gemessen", async () => {
    /*
     * ⛔ FUENFUNDZWANZIG ZEILEN, NICHT EINE: antds Vorgabe sind zehn je Seite. Blaetterte die
     * Tabelle (Sonde S-V13d, bisher nur im e2e-Fall 2 gefangen), stuenden hier zehn Zeilen und
     * eine `.ant-pagination`. Unter `VIRTUELL_AB_ZEILEN` (150), also ohne Virtualisierung.
     */
    const viele = Array.from({ length: 25 }, (_, i) => zeile({ id: `g-${i + 1}` }));
    await mount(<GeraeteTabelle {...eigenschaften({ zeilen: viele, gesamt: 25 })} />);

    expect(queryAll(`${BREIT} tr[data-row-key]`).length, "die Tabelle zeigt nur eine Seite").toBe(25);
    expect(exists(`${BREIT} .ant-pagination`), "die Tabelle blaettert selbst").toBe(false);
  });

  it("die Umschaltung ist CSS: kein JavaScript-Breakpoint in der Insel", () => {
    /*
     * ⛔ DIE REGEL DER SUITE (`core/tabelle/Schmalkarten.tsx`): beide Darstellungen liegen im
     * HTML, die Media Query blendet eine aus. Ein JS-Breakpoint kennt beim ersten Rendern die
     * Fenstergroesse nicht und zeigt einen Wimpernschlag lang die falsche Variante — und in
     * jsdom liefe dann wieder nur ein Zweig; die Faelle oben wuerden rot, aber mit einer
     * Meldung ueber fehlende Zeilen statt ueber die Ursache. ⛔ UEBER ALLE DATEIEN DER INSEL
     * (`inselDateien`), nicht nur die Tabelle: die Werkzeugleiste stuende genauso im Baum.
     * Dieselbe Sperre wie in `ausleihen/AusleihenTabelle.test.tsx`.
     */
    const tabelle = ohneKommentare(readFileSync(QUELLE_TABELLE, "utf8"));
    expect(tabelle, "die Insel schaltet nicht ueber Schmalkarten um").toMatch(/<Schmalkarten</);
    for (const datei of inselDateien()) {
      const quelle = ohneKommentare(readFileSync(`${INSEL_ORDNER}/${datei}`, "utf8"));
      expect(quelle, `${datei}: ein JavaScript-Breakpoint in der Insel`).not.toMatch(
        /useBreakpoint|matchMedia|innerWidth|clientWidth/,
      );
    }
  });
});

describe("radio-Geraeteliste: per Tastatur öffnen und Status am Telefon (IDA-383)", () => {
  it("die erste Spalte trägt einen echten Link auf die Akte", async () => {
    await mount(<GeraeteTabelle {...eigenschaften()} />);
    const link = query(`${BREIT} tr[data-row-key="g-1"] a[data-rolle="radio-geraet-link"]`);
    expect(link.getAttribute("href")).toBe("/admin/geraete/g-1");
    expect(link.textContent).toBe("Florian 1");
    expect(
      queryAll(`${BREIT} tr[data-row-key="g-1"] a[data-rolle="radio-geraet-link"]`).length,
      "mehr als ein Link je Zeile",
    ).toBe(1);
  });

  it("ohne Rufnamenspalte trägt die nächste Spalte den Link", async () => {
    window.localStorage.setItem(SPALTEN_SPEICHER, JSON.stringify(["issi", "status"]));
    await mount(<GeraeteTabelle {...eigenschaften()} />);
    const link = query(`${BREIT} tr[data-row-key="g-1"] a[data-rolle="radio-geraet-link"]`);
    expect(link.getAttribute("href")).toBe("/admin/geraete/g-1");
    expect(link.textContent).toBe("1000001");
  });

  it("die Telefonkarte ist ein Link auf die Akte", async () => {
    await mount(<GeraeteTabelle {...eigenschaften()} />);
    const karte = query('[data-karte-key="g-1"] a[data-rolle="radio-geraet-karte"]');
    expect(karte.getAttribute("href")).toBe("/admin/geraete/g-1");
  });

  it("die Telefonkarte zeigt jeden Status außer einsatzbereit", async () => {
    await mount(
      <GeraeteTabelle
        {...eigenschaften({
          zeilen: [
            zeile({ id: "g-1", status: "Einsatzbereit" }),
            zeile({ id: "g-2", status: "in Reparatur" }),
            zeile({ id: "g-3", status: "ausgemustert" }),
            zeile({ id: "g-4", status: "" }),
          ],
          gesamt: 4,
        })}
      />,
    );
    const status = (id: string) =>
      exists(`[data-karte-key="${id}"] [data-rolle="radio-karte-status"]`)
        ? query(`[data-karte-key="${id}"] [data-rolle="radio-karte-status"]`)
        : null;
    expect(status("g-1"), "einsatzbereit bleibt ruhig").toBeNull();
    expect(status("g-4"), "leer ist einsatzbereit").toBeNull();
    expect(status("g-2")?.textContent).toBe("in Reparatur");
    expect(status("g-2")?.className).toMatch(/ant-tag-warning/);
    expect(status("g-3")?.textContent).toBe("ausgemustert");
    expect(status("g-3")?.className).not.toMatch(/ant-tag-(warning|error|success)/);
  });
});
