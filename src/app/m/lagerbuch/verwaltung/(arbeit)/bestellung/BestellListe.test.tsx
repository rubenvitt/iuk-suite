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
  fill,
  mount,
  query,
  queryAll,
  queryPortal,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import {
  BestellListe,
  type BestellAnzeigeZeile,
} from "./BestellListe";
import type { BestellZeile } from "../../../_lib/lesepfade/bestellung";
import { bestellAnzeigeZeile, dynamic } from "./page";
import { BESTELL_DATEINAME } from "@/app/m/lagerbuch/_lib/bestellExport";
import { bestellListeText } from "@/app/m/lagerbuch/_lib/bestellText";

const mocks = vi.hoisted(() => ({
  markiereBestellt: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("../../../_actions/bestellung", () => ({
  markiereBestellt: mocks.markiereBestellt,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: mocks.refresh }) }));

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

const ids = () => queryAll("[data-zeile]").map((z) => z.getAttribute("data-zeile"));
const zeile = (id: string) => query(`[data-zeile='${id}']`).textContent;
function knopf(text: string): HTMLButtonElement {
  const treffer = queryAll<HTMLButtonElement>("button").find((b) => b.textContent === text || b.getAttribute("aria-label") === text);
  if (!treffer) throw new Error(`Knopf fehlt: ${text}`);
  return treffer;
}
const meldung = () => queryAll("[data-rolle='tat-meldung']")[0]?.textContent ?? "";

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
  it("trennt, was zu bestellen ist, von dem, was unterwegs ist", async () => {
    await mount(<BestellListe zeilen={[BESTELLT, OFFEN, DA]} />);
    expect(queryAll("section[aria-label]").map((g) => [
      g.getAttribute("aria-label"), Array.from(g.querySelectorAll("[data-zeile]")).map((z) => z.getAttribute("data-zeile")),
    ])).toEqual([["Zu bestellen", ["a1"]], ["Bestellt", ["a2", "a3"]]]);
    expect(zeile("a1")).toContain("2 von mindestens 10");
    expect(zeile("a1")).toContain("8 Stk");
    expect(zeile("a2")).toContain("seit 01.08.2026");
    expect(zeile("a3")).toContain("Ware ist da");
    expect(query<HTMLAnchorElement>("[data-zeile='a1'] a").getAttribute("href")).toBe("/verwaltung/artikel?artikel=a1");
  });

  it("merkt mit einem Tipp vor, sagt es und nimmt es zurück", async () => {
    await mount(<BestellListe zeilen={ZEILEN} lagerId="handlager" />);
    await clickElement(knopf("Mullbinde ist bestellt"));
    await warteAuf(() => meldung().includes("Mullbinde: bestellt"), "Meldung");
    expect(mocks.markiereBestellt).toHaveBeenCalledWith({ artikelIds: ["a1"], bestellt: true, lagerId: "handlager" });
    // Der Stand kommt vom Server, nicht aus der Insel.
    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    await clickElement(knopf("Rückgängig"));
    await warteAuf(() => mocks.markiereBestellt.mock.calls.length === 2, "Rückweg");
    expect(mocks.markiereBestellt).toHaveBeenLastCalledWith({ artikelIds: ["a1"], bestellt: false, lagerId: "handlager" });
  });

  it("nennt den Knopf nach dem, was er heißt: „Doch nicht“ unterwegs, „Erledigt“ bei eingetroffener Ware", async () => {
    await mount(<BestellListe zeilen={ZEILEN} />);
    expect(knopf("Pflaster wieder offen").textContent).toBe("Doch nicht");
    expect(knopf("Kompresse erledigt").textContent).toBe("Erledigt");
    await clickElement(knopf("Kompresse erledigt"));
    await warteAuf(() => mocks.markiereBestellt.mock.calls.length === 1, "Action");
    expect(mocks.markiereBestellt).toHaveBeenCalledWith({ artikelIds: ["a3"], bestellt: false });
  });

  it("merkt alle offenen in EINER Anfrage vor, aber nur die gezeigten", async () => {
    const weitere = [{ ...OFFEN, id: "b1", name: "Schere", fach: "C1" }, { ...OFFEN, id: "b2", name: "Mullkompresse", fach: "C2" }];
    await mount(<BestellListe zeilen={[...ZEILEN, ...weitere]} />);
    expect(knopf("Alle 3 bestellt")).toBeTruthy();
    await fill("input[type='search']", "mull");
    await clickElement(knopf("Alle 2 bestellt"));
    await warteAuf(() => meldung().includes("2 Artikel: bestellt"), "Meldung");
    expect(mocks.markiereBestellt.mock.calls).toEqual([[{ artikelIds: ["a1", "b2"], bestellt: true }]]);
  });

  it("zeigt den Satz der Action und frischt dann nichts auf", async () => {
    mocks.markiereBestellt.mockResolvedValueOnce({ ok: false, fehler: "Diesen Artikel gibt es nicht mehr. Lade die Seite neu." });
    await mount(<BestellListe zeilen={ZEILEN} />);
    await clickElement(knopf("Mullbinde ist bestellt"));
    await warteAuf(() => meldung().includes("Diesen Artikel gibt es nicht mehr."), "Meldung");
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("zeigt bei einem Runtimefehler einen festen Satz ohne Interna", async () => {
    mocks.markiereBestellt.mockRejectedValueOnce(new Error("SQLITE intern und geheim"));
    await mount(<BestellListe zeilen={ZEILEN} />);
    await clickElement(knopf("Mullbinde ist bestellt"));
    await warteAuf(() => meldung().includes("Das konnte nicht gespeichert werden."), "Meldung");
    expect(document.body.textContent).not.toContain("SQLITE");
  });

  it("sucht über Artikel und Fach", async () => {
    await mount(<BestellListe zeilen={ZEILEN} />);
    // „a1" ist das Fach von Mullbinde.
    await fill("input[type='search']", "a1");
    expect(ids()).toEqual(["a1"]);
    await fill("input[type='search']", "gibt es nicht");
    expect(document.body.textContent).toContain("Kein Treffer");
  });

  it("sagt bei leerem Vorschlag, dass nichts zu bestellen ist", async () => {
    await mount(<BestellListe zeilen={[]} />);
    expect(document.body.textContent).toContain("Nichts zu bestellen");
    await unmount();
    await mount(<BestellListe zeilen={ZEILEN} />);
    expect(document.body.textContent).not.toContain("Nichts zu bestellen");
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
    expect(document.body.textContent).not.toContain("Liste kopiert");
    await act(async () => { geschrieben?.(); });
    await warteAuf(
      () => document.body.textContent?.includes("Liste kopiert") === true,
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
