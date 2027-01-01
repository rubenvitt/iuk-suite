// @vitest-environment jsdom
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
  fill,
  mount,
  query,
  queryAll,
  queryPortal,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import {
  BestellListe,
  statusChip,
  type BestellAnzeigeZeile,
} from "./BestellListe";
import type { BestellZeile } from "../../../_lib/lesepfade/bestellung";
import { bestellAnzeigeZeile, dynamic } from "./page";
import { BESTELL_DATEINAME } from "@/app/m/lagerbuch/_lib/bestellExport";
import { bestellListeText } from "@/app/m/lagerbuch/_lib/bestellText";

/**
 * DER RAHMEN UM DIE BREITE DARSTELLUNG (DRK-451).
 *
 * ⚠️ SEIT DIESE TABELLE EINE `Kartentabelle` IST, STEHT JEDE ZEILE ZWEIMAL IM
 * BAUM — einmal als Tabellenzeile, einmal als Karte. Beide tragen dieselben
 * Marken, und das ist richtig: `display: none` nimmt die verborgene aus dem
 * Zugaenglichkeitsbaum, ein Greifer ueber das DOM sieht sie trotzdem. jsdom
 * wertet die Media Query gar nicht aus, dort sind also BEIDE „da".
 *
 * ⚠️ OHNE DIESEN RAHMEN MISST EIN FALL DIE DOPPELTE MENGE, und die Meldung
 * fuehrt in die Irre: „erwartet 2, bekommen 4" liest sich wie ein doppelt
 * gerenderter Lesepfad, nicht wie zwei Darstellungen derselben Zeile.
 *
 * ⚠️ `tbody`- UND `thead`-GREIFER BRAUCHEN IHN NICHT — eine Karte hat weder das
 * eine noch das andere. Eingerahmt wird nur, was ohne sie greift.
 */
const BREIT = '[data-rolle="breitansicht"]';


const mocks = vi.hoisted(() => ({
  markiereBestellt: vi.fn(),
}));

vi.mock("../../../_actions/bestellung", () => ({
  markiereBestellt: mocks.markiereBestellt,
}));

const OFFEN = {
  id: "a1",
  name: "Mullbinde",
  einheit: "Stk",
  fach: "A1",
  bestand: 2,
  mindestbestand: 10,
  vorschlag: 8,
  bestellt: false,
  bestelltSeitText: null,
  wareOffenbarDa: false,
} satisfies BestellAnzeigeZeile;

const BESTELLT = {
  id: "a2",
  name: "Pflaster",
  einheit: "Pkg",
  fach: "B2",
  bestand: 0,
  mindestbestand: 5,
  vorschlag: 5,
  bestellt: true,
  bestelltSeitText: "01.08.2026",
  wareOffenbarDa: false,
} satisfies BestellAnzeigeZeile;

const DA = {
  ...BESTELLT,
  id: "a3",
  name: "Kompresse",
  bestand: 5,
  vorschlag: 0,
  wareOffenbarDa: true,
} satisfies BestellAnzeigeZeile;

/**
 * Der Rueckfall-Zweig OHNE Datum (`BestellListe.tsx:42`, `bestelltSeitText:
 * null`) — bislang von keinem Test (weder Funktion noch DOM) erreicht.
 */
const BESTELLT_OHNE_DATUM = {
  ...BESTELLT,
  id: "a4",
  name: "Kanuele",
  bestelltSeitText: null,
} satisfies BestellAnzeigeZeile;

const ZEILEN = [OFFEN, BESTELLT, DA];
const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);

beforeAll(() => {
  // rc-table fragt den nicht implementierten jsdom-Pseudoelement-Zweig ab.
  // Fuer diese DOM-Tests genuegt die reale Berechnung des Basiselements.
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
    getComputedStyleOhnePseudo(element),
  );
});

beforeEach(() => {
  mocks.markiereBestellt.mockResolvedValue({ ok: true });
});

afterEach(async () => {
  await unmount();
  vi.clearAllMocks();
});

afterAll(() => vi.restoreAllMocks());

/**
 * `kopieren()` ist NICHT durch `useTransition` gefuehrt (anders als
 * `markierungAendern`) — sie haengt `.then()`/`.catch()` an ein rohes Promise.
 * Ein `await clickElement(...)` flusht deshalb nicht garantiert bis zur
 * Zustandsaenderung; dass es empirisch klappt, waere ein Zufall der
 * Microtask-Reihenfolge, kein Vertrag (Lehre aus T165s Befund 1). Deshalb
 * hier dasselbe Poll-Idiom wie `ArtikelTable.test.tsx:138-149`.
 */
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

/** Kreuzt eine Zeile in der breiten Darstellung an. */
async function waehle(id: string): Promise<void> {
  await clickElement(query(`${BREIT} tbody tr[data-row-key='${id}'] input[type='checkbox']`));
}

function sammelKnopf(beschriftung: string): HTMLButtonElement {
  const knopf = queryAll<HTMLButtonElement>("[data-testid='bestell-sammelleiste'] button")
    .find((b) => (b.textContent ?? "").startsWith(beschriftung));
  if (!knopf) throw new Error(`Kein Sammelknopf „${beschriftung}"`);
  return knopf;
}

function chipVon(id: string): string | null {
  return query(`${BREIT} tbody tr[data-row-key='${id}'] [data-statuschip]`).textContent;
}

describe("statusChip — Auflage 17", () => {
  it("nennt das Datum statt eines blossen Hakens", () => {
    expect(statusChip(BESTELLT)).toEqual({
      ton: "ok",
      text: "bestellt seit 01.08.2026",
    });
  });

  it("nennt die weiterhin stehende, aber inzwischen gedeckte Markierung ehrlich", () => {
    expect(statusChip(DA)).toEqual({
      ton: "gelb",
      text: "Ware offenbar eingetroffen",
    });
  });

  it("nennt eine noch nicht markierte Position offen", () => {
    expect(statusChip(OFFEN)).toEqual({ ton: "rot", text: "offen" });
  });

  /**
   * Der Rueckfall-Zweig OHNE Datum (`BestellListe.tsx:42`) — bislang
   * ungetestet. T174-Befund: §12.1 Punkt 5 verlangt einen Nachfolger, der den
   * Chip-Zustand `bestellt` textlich unterscheidbar haelt; ohne diesen Fall
   * gibt es im Bestand keine Zeile, deren Text ueberhaupt bloss "bestellt"
   * lautet.
   */
  it("faellt ohne Datum auf den blossen Text zurueck", () => {
    expect(statusChip(BESTELLT_OHNE_DATUM)).toEqual({ ton: "ok", text: "bestellt" });
  });
});

/**
 * NACHFOLGER von `lagerbuch/e2e/inventur.spec.ts:29` (§12.1 Punkt 5): dort
 * trennte `getByText("bestellt", { exact: true })` den Zeilen-Chip von einer
 * Fussnote "Bestellt …". Die neue Oberflaeche hat keine Fussnote mehr — der
 * Wortlaut wanderte in den Chip-Text selbst ("bestellt seit <Datum>", §5.5).
 * Die verbliebene Kollisionsgefahr ist eine ANDERE: `bestellt` ist als
 * Teilstring in `bestellt seit …` enthalten. Diese Zeile prueft, dass eine
 * exakte Textsuche nach "bestellt" NUR den datumslosen Chip trifft, nicht den
 * datierten — die Zusicherung wandert mit dem Text, nicht gegen ihn (T174,
 * Verschiebung 5 aus §8 des Plans).
 */
describe("statusChip-Text im DOM — exakte Trennung ohne Teilstring-Kollision", () => {
  it("'bestellt' (exact) trifft nur den datumslosen Chip, nie 'bestellt seit …'", async () => {
    await mount(<BestellListe zeilen={[BESTELLT_OHNE_DATUM, BESTELLT]} />);
    const chipTexte = queryAll(`${BREIT} [data-statuschip]`).map((el) => el.textContent);
    expect(chipTexte.filter((text) => text === "bestellt")).toHaveLength(1);
    expect(chipTexte.filter((text) => text === "bestellt seit 01.08.2026")).toHaveLength(1);
  });
});

describe("RSC-/Client-Grenze", () => {
  it("formatiert Europe/Berlin und reicht kein Date in die Client-Insel weiter", () => {
    const roh: BestellZeile = {
      id: "a4",
      name: "Pflaster",
      einheit: "Pkg",
      fach: "B2",
      bestand: 0,
      mindestbestand: 5,
      vorschlag: 5,
      bestellt: true,
      // In UTC noch am Vortag, in Berlin bereits am Folgetag.
      bestelltSeit: new Date("2026-08-01T23:30:00Z"),
      wareOffenbarDa: false,
    };
    const anzeige = bestellAnzeigeZeile(roh);
    expect(anzeige.bestelltSeitText).toBe("02.08.2026");
    expect("bestelltSeit" in anzeige).toBe(false);
    expect((Object.values(anzeige) as unknown[]).some((wert) => wert instanceof Date)).toBe(false);
  });

  it("erfindet ohne Markierung kein Datum und haelt die Route dynamisch", () => {
    const roh: BestellZeile = {
      id: "a5",
      name: "Mullbinde",
      einheit: "Stk",
      fach: "A1",
      bestand: 2,
      mindestbestand: 10,
      vorschlag: 8,
      bestellt: false,
      bestelltSeit: null,
      wareOffenbarDa: false,
    };
    expect(bestellAnzeigeZeile(roh).bestelltSeitText).toBeNull();
    expect(dynamic).toBe("force-dynamic");
  });
});

describe("BestellListe", () => {
  it("traegt die sechs verbindlichen Spalten und stabile Tabellenattribute", async () => {
    await mount(<BestellListe zeilen={ZEILEN} />);
    expect(queryAll("thead th").map((th) => th.textContent)).toEqual([
      "",
      "Artikel",
      "Fach",
      "Bestand / Min.",
      "Status",
      "Vorschlag",
    ]);
    expect(query("table").getAttribute("aria-label")).toBe("Bestellvorschlag");
    expect(
      queryAll("tbody tr")
        .map((tr) => tr.getAttribute("data-row-key"))
        .filter(Boolean),
    ).toEqual(["a1", "a2", "a3"]);
  });

  /**
   * IDA-238 — KEIN RUNDER, UNBESCHRIFTETER KNOPF JE ZEILE MEHR. Den Zustand
   * sagt die Statusspalte in Worten; gehandelt wird ueber die Auswahl.
   */
  it("traegt je Zeile ein Auswahlkreuzchen und keinen Zeilenknopf", async () => {
    await mount(<BestellListe zeilen={ZEILEN} />);
    expect(queryAll(`${BREIT} tbody button`)).toHaveLength(0);
    expect(queryAll(`${BREIT} tbody tr[data-row-key] input[type='checkbox']`)).toHaveLength(3);
    // Ohne Auswahl keine Sammelleiste — sie waere eine Aktion ohne Gegenstand.
    expect(exists("[data-testid='bestell-sammelleiste']")).toBe(false);
  });

  it("zaehlt in den Knoepfen, was die Aktion wirklich aendert", async () => {
    await mount(<BestellListe zeilen={ZEILEN} />);
    await waehle("a1");
    await waehle("a2");

    expect(query("[data-testid='bestell-sammelleiste']").textContent).toContain("2 ausgewählt");
    expect(sammelKnopf("Als bestellt markieren").textContent).toContain("(1)");
    expect(sammelKnopf("Markierung zurücknehmen").textContent).toContain("(1)");
  });

  it("markiert die Auswahl in EINER Anfrage und faelscht den Zustand nicht optimistisch", async () => {
    mocks.markiereBestellt.mockResolvedValueOnce({ ok: true, wert: { betroffen: 1 } });
    await mount(<BestellListe zeilen={ZEILEN} />);
    await waehle("a1");
    await waehle("a2");

    await clickElement(sammelKnopf("Als bestellt markieren"));
    await warteAuf(() => exists(".ant-alert-success"), "Erfolgsmeldung");

    // Nur die offene Zeile — die schon markierte behaelt ihr Datum.
    expect(mocks.markiereBestellt).toHaveBeenCalledTimes(1);
    expect(mocks.markiereBestellt).toHaveBeenCalledWith({ artikelIds: ["a1"], bestellt: true });
    expect(query(".ant-alert-success").textContent).toContain("1 Artikel als bestellt markiert.");
    // Der Status kommt vom Server, nicht aus der Insel.
    expect(chipVon("a1")).toBe("offen");
    expect(exists("[data-testid='bestell-sammelleiste']")).toBe(false);
  });

  it("nimmt die Markierung mit `bestellt: false` zurueck, ebenfalls ohne Optimismus", async () => {
    mocks.markiereBestellt.mockResolvedValueOnce({ ok: true, wert: { betroffen: 2 } });
    await mount(<BestellListe zeilen={ZEILEN} />);
    await waehle("a2");
    await waehle("a3");

    await clickElement(sammelKnopf("Markierung zurücknehmen"));
    await warteAuf(() => exists(".ant-alert-success"), "Erfolgsmeldung");

    expect(mocks.markiereBestellt).toHaveBeenCalledWith({
      artikelIds: ["a2", "a3"],
      bestellt: false,
    });
    expect(query(".ant-alert-success").textContent).toContain("Markierung an 2 Artikel zurückgenommen.");
    expect(chipVon("a2")).toBe("bestellt seit 01.08.2026");
  });

  it("beobachtet fachliche Actionfehler als Warnung und laesst die Auswahl stehen", async () => {
    mocks.markiereBestellt.mockResolvedValueOnce({
      ok: false,
      fehler: "Die Bestellmarkierung konnte nicht gespeichert werden. Versuch es bitte noch einmal.",
    });
    await mount(<BestellListe zeilen={ZEILEN} />);
    await waehle("a1");
    await clickElement(sammelKnopf("Als bestellt markieren"));
    await warteAuf(() => exists(".ant-alert-warning"), "fachliche Warnung");

    expect(query(".ant-alert-warning").textContent).toContain(
      "Die Bestellmarkierung konnte nicht gespeichert werden. Versuch es bitte noch einmal.",
    );
    expect(chipVon("a1")).toBe("offen");
    expect(query("[data-testid='bestell-sammelleiste']").textContent).toContain("1 ausgewählt");
  });

  it("zeigt bei einem Runtimefehler eine allgemeine Warnung ohne Interna", async () => {
    mocks.markiereBestellt.mockRejectedValueOnce(new Error("SQLITE intern und geheim"));
    await mount(<BestellListe zeilen={ZEILEN} />);
    await waehle("a1");
    await clickElement(sammelKnopf("Als bestellt markieren"));
    await warteAuf(() => exists(".ant-alert-warning"), "Laufzeitwarnung");
    const text = query(".ant-alert-warning").textContent ?? "";
    expect(text).toContain("Die Bestellmarkierung konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    expect(text).not.toContain("SQLITE intern und geheim");
  });

  it("streicht bestellte Zeilen nicht mehr durch — die Statusspalte sagt es", async () => {
    await mount(<BestellListe zeilen={ZEILEN} />);
    const namen = queryAll<HTMLElement>(`${BREIT} tbody tr[data-row-key] td span`)
      .filter((el) => ["Mullbinde", "Pflaster", "Kompresse"].includes(el.textContent ?? ""));
    expect(namen).toHaveLength(3);
    for (const name of namen) expect(name.style.textDecoration).toBe("");
  });

  it("sucht ueber Artikel und Fach, und die Auswahl ueberlebt die Suche", async () => {
    await mount(<BestellListe zeilen={ZEILEN} />);
    await waehle("a2");
    // „a1" ist das FACH von Mullbinde — die Suche liest beide Spalten.
    await fill("input[type='search']", "a1");
    // Die Suche ist entprellt (200 ms, `useEntprellt`).
    await act(async () => {
      await new Promise((fertig) => setTimeout(fertig, 250));
    });

    expect(queryAll(`${BREIT} tbody tr[data-row-key]`).map((tr) => tr.getAttribute("data-row-key")))
      .toEqual(["a1"]);
    expect(query("[data-testid='trefferanzeige']").textContent).toBe("1 von 3");
    expect(query("[data-testid='bestell-sammelleiste']").textContent).toContain("1 ausgewählt");
  });

  /**
   * DRK-194 (a) — DER LEERTEXT HATTE EINEN ORT UND KEINEN TEST.
   *
   * ⛔ ER IST DER EINZIGE FALL, IN DEM DIE SEITE NICHTS ZEIGT, und gerade deshalb
   * braucht er einen: eine leere Tabelle ohne Text sieht aus wie eine, die noch
   * laedt oder die einen Fehler verschluckt hat. Der Satz sagt beides nicht —
   * er sagt, dass NICHTS ZU BESTELLEN IST, und das ist eine Auskunft.
   *
   * ⚠️ GEPRUEFT WIRD DER GERENDERTE TEXT, NICHT DIE PROP. Ein `locale={{ emptyText }}`
   * an der falschen Stelle — etwa an einer inneren Tabelle statt an der
   * `Datentabelle` — waere typkorrekt und stuende nie auf dem Schirm. Dieselbe
   * Richtung wie der Scrollvertrag darunter: geprueft wird die Wirkung am DOM.
   */
  it("sagt bei leerem Vorschlag, dass nichts zu bestellen ist", async () => {
    await mount(<BestellListe zeilen={[]} />);

    expect(queryAll("tbody tr[data-row-key]")).toHaveLength(0);
    expect(document.body.textContent)
      .toContain("Nichts zu bestellen");

    /*
     * ⚠️ DIE GEGENPROBE, ohne die der Fall auch ueber einem Rahmen gruen waere, der
     * den Satz IMMER zeigt: mit Zeilen darf er nicht dastehen. „Nichts zu bestellen"
     * neben drei Unterbestaenden waere die teuerste Sorte 200.
     */
    await unmount();
    await mount(<BestellListe zeilen={ZEILEN} />);
    expect(document.body.textContent)
      .not.toContain("Nichts zu bestellen");
  });

  it("verriegelt pagination und den horizontalen Scrollvertrag", async () => {
    const elf = Array.from({ length: 11 }, (_, index) => ({
      ...OFFEN,
      id: `viele-${index}`,
      name: `Artikel ${index}`,
    }));
    await mount(<BestellListe zeilen={elf} />);
    // `pagination={false}` und `scroll={{ x: "max-content" }}` standen bis zur
    // Umstellung auf `@/core/tabelle` hier im Quelltext. Beides ist jetzt
    // Vorgabe der `Datentabelle`; geprueft wird die WIRKUNG am DOM — elf
    // Zeilen bleiben elf Zeilen, ohne Blätterwerk.
    expect(exists(".ant-pagination")).toBe(false);
    expect(queryAll("tbody tr[data-row-key]")).toHaveLength(11);
    expect(query<HTMLTableElement>("table").style.width).toBe("max-content");
  });

  /**
   * ⚠️ DER BEWEIS, DASS DER VORSCHLAG UEBER DIE ZAHL SORTIERT.
   * Als Zeichenkette stuende „10" vor „2"; nur ueber den Rohwert steht 2 vorn.
   */
  it("sortiert den Vorschlag über die Zahl, nicht über den Anzeigetext", async () => {
    const wenig = { ...OFFEN, id: "wenig", name: "Wenig", vorschlag: 2 };
    const viel = { ...OFFEN, id: "viel", name: "Viel", vorschlag: 10 };
    await mount(<BestellListe zeilen={[viel, wenig]} />);

    const kopf = queryAll<HTMLElement>("thead th")
      .find((th) => (th.textContent ?? "").includes("Vorschlag"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-column-sorters")!);

    expect(queryAll("tbody tr[data-row-key]").map((tr) => tr.getAttribute("data-row-key")))
      .toEqual(["wenig", "viel"]);
  });
});

/**
 * ENTSCHEIDUNG 9-A / 9-D (Task 166). Teil 5 (T145) legte beide Knoepfe mit
 * `disabled` an; hier faellt es. Die beiden Wege liefern absichtlich
 * VERSCHIEDEN VIELE ZEILEN — CSV alle, Zwischenablage nur die offenen —,
 * und das wird an den Beschriftungen sichtbar statt still vereinheitlicht.
 */
describe("Ausgabewege der Bestellliste (§9.1–§9.3)", () => {
  it("stellt beide Knoepfe frei", async () => {
    await mount(<BestellListe zeilen={ZEILEN} />);
    expect(query("[data-testid='lb-kopieren']").hasAttribute("disabled")).toBe(false);
    expect(query("[data-testid='lb-excel']").hasAttribute("disabled")).toBe(false);
  });

  /**
   * ENTSCHEIDUNG 9-A: die beiden Wege liefern verschieden viele Zeilen, und das
   * bleibt so. Geaendert werden nur die Beschriftungen — heute verraten sie
   * nichts, und eine stille Vereinheitlichung waere eine Fachentscheidung im
   * Gewand einer Aufraeumarbeit.
   *
   * `textContent` NICHT per `toBe`: der Knopf traegt ein `<Ikone>` vor dem
   * Text, `textContent` sammelt also mehr ein als nur die Beschriftung.
   */
  it("beschriftet den Zeilenumfang", async () => {
    await mount(<BestellListe zeilen={ZEILEN} />);
    expect(query("[data-testid='lb-kopieren']").textContent).toContain("Liste kopieren (nur offene)");
    expect(query("[data-testid='lb-excel']").textContent).toContain("Excel (alle Zeilen)");
  });

  /**
   * ⚠️ SEIT DRK-186 EINE MAPPE STATT EINER CSV, und damit prueft dieser Test
   * etwas anderes als vorher: nicht mehr den Rumpf eines Blobs, sondern die
   * Argumente, mit denen die Bibliothek gerufen wird. Der Weg selbst hat sich
   * geaendert — kein `new Blob` und kein `URL.createObjectURL` mehr, das macht
   * `write-excel-file` intern; die Insel ruft nur noch `xlsxHerunterladen`.
   *
   * DIE BIBLIOTHEK WIRD BEIM KLICK NACHGELADEN (9-E), deshalb der Mock auf den
   * dynamischen Import und `vi.resetModules()` davor: ohne den Reset haelt
   * Vitest den Import aus einem frueheren Fall im Modul-Cache fest und der neue
   * Mock griffe nie (Muster aus `qr/HistoryOwner.test.tsx`).
   */
  it("baut die Mappe aus allen Zeilen und benennt sie konstant", async () => {
    vi.resetModules();
    let fertig: () => void = () => {};
    const geschrieben = new Promise<void>((aufloesen) => { fertig = aufloesen; });
    const toFile = vi.fn(() => { fertig(); return Promise.resolve(); });
    const schreiben = vi.fn().mockReturnValue({ toFile });
    vi.doMock("write-excel-file/browser", () => ({ default: schreiben }));

    await mount(<BestellListe zeilen={ZEILEN} />);
    await clickElement(query("[data-testid='lb-excel']"));
    await act(async () => { await geschrieben; });

    const [mappe] = schreiben.mock.calls[0];
    expect(mappe).toHaveLength(1);
    const [blatt] = mappe;
    expect(blatt.sheet).toBe("Bestellvorschlag");
    // Literalwerte gegen den Zeilenumfang: die Mappe nimmt AUCH die bereits
    // bestellten Zeilen (BESTELLT, DA) mit — Kopfzeile + 3 Zeilen, alle drei
    // Namen vertreten.
    expect(blatt.data).toHaveLength(4);
    const namen = blatt.data.slice(1).map((z: { value: unknown }[]) => z[0].value);
    expect(namen).toContain("Mullbinde");
    expect(namen).toContain("Pflaster");
    expect(namen).toContain("Kompresse");
    // Der Dateiname ist byte-genau die Konstante, kein Datum.
    expect(toFile).toHaveBeenCalledWith(BESTELL_DATEINAME);
  });

  /**
   * ENTSCHEIDUNG 9-A: der Gegentest zu oben. `bestellListeText(ZEILEN)` filtert
   * SELBST auf `!bestellt` — ein Vergleich nur dagegen waere zirkulaer, gruen
   * auch dann, wenn die Komponente versehentlich ALLE Zeilen uebergaebe. Der
   * Literalwert "8 × Mullbinde" pinnt den Unterschied: von den drei Zeilen ist
   * OFFEN (Vorschlag 8) die einzige mit `bestellt: false`.
   */
  it("kopiert nur die offenen Zeilen", async () => {
    const schreiben = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: schreiben } });
    await mount(<BestellListe zeilen={ZEILEN} />);
    await clickElement(query("[data-testid='lb-kopieren']"));
    expect(schreiben).toHaveBeenCalledWith("8 × Mullbinde");
    expect(schreiben).toHaveBeenCalledWith(bestellListeText(ZEILEN));
    vi.unstubAllGlobals();
  });

  /**
   * 1:1 aus BestellListe.tsx — beide Meldungen bleiben wortgleich.
   *
   * `kopieren()` haengt an KEIN `useTransition` (anders als
   * `markierungAendern`) — ein manuell aufloesbares Promise plus `warteAuf`
   * beweist den Uebergang echt, statt sich auf die Microtask-Reihenfolge
   * innerhalb von `clickElement`s `act()` zu verlassen (Lehre aus T165s
   * Befund 1: ein Quelltext-Scan oder ein zufaellig gruener Timing-Zufall
   * ist keine Verhaltenszusicherung).
   */
  it("meldet den Erfolg wortgleich, nach Abschluss des Schreibvorgangs", async () => {
    let geschrieben: (() => void) | undefined;
    const schreiben = vi.fn(() => new Promise<void>((resolve) => { geschrieben = resolve; }));
    vi.stubGlobal("navigator", { clipboard: { writeText: schreiben } });
    await mount(<BestellListe zeilen={ZEILEN} />);
    await clickElement(query("[data-testid='lb-kopieren']"));
    expect(document.body.textContent).not.toContain("Bestellliste kopiert");
    await act(async () => { geschrieben?.(); });
    await warteAuf(
      () => document.body.textContent?.includes("Bestellliste kopiert") === true,
      "Erfolgsmeldung nach aufgeloestem writeText",
    );
    vi.unstubAllGlobals();
  });

  /**
   * ENTSCHEIDUNG 9-D — DER RUECKFALLWEG. `navigator.clipboard` verlangt einen
   * secure context; unter `lagerbuch.localtest.me` gibt es den nicht, weil
   * Browser die HOSTZEICHENKETTE bewerten (localhost, *.localhost, 127.0.0.1)
   * und nicht die aufgeloeste Adresse. Ohne diese Pruefung meldet die Oberflaeche
   * „Kopieren fehlgeschlagen" — das liest sich wie ein Fehler des Moduls und ist
   * eine Eigenschaft der Umgebung.
   */
  it("zeigt ohne secure context den Text zum Markieren statt einer Fehlermeldung", async () => {
    vi.stubGlobal("navigator", {});   // kein clipboard
    await mount(<BestellListe zeilen={ZEILEN} />);
    await clickElement(query("[data-testid='lb-kopieren']"));
    expect(document.body.textContent).not.toContain("Das Kopieren hat nicht geklappt. Markier den Text und kopier ihn von Hand.");
    expect(document.body.textContent).toContain(
      "Diese Umgebung erlaubt keinen Zugriff auf die Zwischenablage. Text markieren und kopieren.",
    );
    // DER VERTRAG IST DER TEXTINHALT, NICHT DER TRANSPORTWEG: zeichengleich
    // derselbe String wie im Erfolgsfall.
    expect(queryPortal<HTMLTextAreaElement>("textarea").value).toBe(bestellListeText(ZEILEN));
    vi.unstubAllGlobals();
  });

  /**
   * Der echte Fehlerfall bleibt und behaelt seinen Wortlaut. Manuell
   * ablehnbares Promise aus demselben Grund wie beim Erfolgsfall oben: der
   * `.catch()`-Zweig haengt nicht an einem `useTransition`.
   */
  it("meldet einen echten Fehlschlag wortgleich", async () => {
    let ablehnen: ((grund: Error) => void) | undefined;
    const schreiben = vi.fn(() => new Promise<void>((_resolve, reject) => { ablehnen = reject; }));
    vi.stubGlobal("navigator", { clipboard: { writeText: schreiben } });
    await mount(<BestellListe zeilen={ZEILEN} />);
    await clickElement(query("[data-testid='lb-kopieren']"));
    await act(async () => { ablehnen?.(new Error("nope")); });
    await warteAuf(
      () => document.body.textContent?.includes("Das Kopieren hat nicht geklappt. Markier den Text und kopier ihn von Hand.") === true,
      "Fehlermeldung nach abgelehntem writeText",
    );
    expect(document.body.textContent).not.toContain("nope");
    vi.unstubAllGlobals();
  });
});
