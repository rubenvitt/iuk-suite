// @vitest-environment jsdom

import { act, isValidElement, type ReactElement, type ReactNode } from "react";
import { Card } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickElement,
  mount,
  rerender,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import { bzGeraete, bzKontrollen, lagerorte } from "../../../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../../../_db/testdb";
import { BZ_LOGBUCH_GRENZE } from "../../../../_lib/grenzen";
import { Kachel } from "../../../../_ui/Kachel";
import { LinkKnopf } from "../../../../_ui/LinkKnopf";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { BeachtungEditor } from "./BeachtungEditor";
import { BzAktivToggle } from "./BzAktivToggle";
import {
  BzLogbuchTabelle,
  type BzLogbuchAnzeigeZeile,
} from "./BzLogbuchTabelle";
import {
  ReferenzEditor,
  type BzEditorWerte,
} from "./ReferenzEditor";
import { bzGeraetInhalt, dynamic } from "./page";
import { optionTrifft } from "@/core/formular/auswahl";

type LoeschProbeProps = {
  name: string;
  typLabel: string;
  pruefen: () => Promise<{
    loeschbar: boolean;
    grund?: string;
    kannDeaktivieren?: boolean;
  }>;
  onLoeschen: () => Promise<void>;
  onDeaktivieren?: () => Promise<void>;
};

const mocks = vi.hoisted(() => ({
  geraetSpeichern: vi.fn(),
  setGeraetAktiv: vi.fn(),
  pruefeLoeschbar: vi.fn(),
  loescheElement: vi.fn(),
  deaktiviereElement: vi.fn(),
  push: vi.fn(),
  loeschProps: null as LoeschProbeProps | null,
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("../../../../_actions/bz", () => ({
  geraetSpeichern: (...args: unknown[]) => mocks.geraetSpeichern(...args),
  setGeraetAktiv: (...args: unknown[]) => mocks.setGeraetAktiv(...args),
  kontrolleStornieren: vi.fn(),
}));

vi.mock("../../../../_actions/loeschen", () => ({
  pruefeLoeschbar: (...args: unknown[]) => mocks.pruefeLoeschbar(...args),
  loescheElement: (...args: unknown[]) => mocks.loescheElement(...args),
  deaktiviereElement: (...args: unknown[]) => mocks.deaktiviereElement(...args),
}));

vi.mock("../../../../_ui/LoeschButton", () => ({
  LoeschButton: (props: LoeschProbeProps) => {
    mocks.loeschProps = props;
    return <div data-rolle="loesch-probe">Löschbereich</div>;
  },
}));

const NOW = new Date("2026-08-07T12:00:00Z");
const EDITOR_WERTE: BzEditorWerte = {
  id: "bz-1",
  fachLabel: "Fach 1",
  name: "Accu-Chek A",
  barcode: "1234567890128",
  lagerortId: "rtw-1",
  streifenLot: "LOT-NEU",
  level1Label: "Level 1",
  level1Min: 40,
  level1Max: 60,
  level2Label: "Level 2",
  level2Min: 250,
  level2Max: 350,
};
const LAGERORT_OPTIONEN = [
  { id: "rtw-1", name: "RTW 1", typ: "fahrzeug" as const,
    kennung: "MS-1", einheitenart: "fahrzeug" as const },
  // DRK-309: eine Tasche in derselben Wahl — ohne Kennung, wie im Leben.
  { id: "tasche-1", name: "Sanitätstasche 1", typ: "fahrzeug" as const,
    kennung: null, einheitenart: "tasche" as const },
  { id: "handlager", name: "Handlager", typ: "lager" as const,
    kennung: null, einheitenart: null },
];

let t: TestDb;

function kontrolle({
  id,
  ts,
  refSnapshot,
  kommentar,
}: {
  id: string;
  ts: Date;
  refSnapshot: string | null;
  kommentar: string | null;
}) {
  return {
    id,
    geraetId: "bz-1",
    ts,
    quelleTyp: "system" as const,
    quelleId: "test",
    level1Wert: 50,
    level1ImBereich: true,
    level2Wert: 300,
    level2ImBereich: true,
    kompresseVerfall: "2027-01",
    sticks: 12,
    lanzetten: 8,
    batterieGewechselt: true,
    kommentar,
    bestanden: true,
    refSnapshot,
  };
}

function elementeVomTyp(wert: ReactNode, typ: unknown): ReactElement[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (!isValidElement(wert)) return [];
  const treffer = wert.type === typ ? [wert] : [];
  const kinder = (wert.props as { children?: ReactNode }).children;
  return [...treffer, ...elementeVomTyp(kinder, typ)];
}

function textVon(wert: ReactNode): string {
  if (wert === null || wert === undefined || typeof wert === "boolean") return "";
  if (typeof wert === "string" || typeof wert === "number") return String(wert);
  if (Array.isArray(wert)) return wert.map(textVon).join("");
  if (!isValidElement(wert)) return "";
  return textVon((wert.props as { children?: ReactNode }).children);
}

function enthaeltDate(wert: unknown): boolean {
  if (wert instanceof Date) return true;
  if (Array.isArray(wert)) return wert.some(enthaeltDate);
  if (wert && typeof wert === "object") return Object.values(wert).some(enthaeltDate);
  return false;
}

function istRekursivJsonSicher(wert: unknown): boolean {
  if (wert === null || typeof wert === "string" || typeof wert === "boolean") return true;
  if (typeof wert === "number") return Number.isFinite(wert);
  if (Array.isArray(wert)) return wert.every(istRekursivJsonSicher);
  if (typeof wert !== "object" || isValidElement(wert) || wert instanceof Date) return false;
  if (Object.getPrototypeOf(wert) !== Object.prototype) return false;
  return Object.values(wert).every(istRekursivJsonSicher);
}

async function warte(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function feldSetzen(selector: string, wert: string): Promise<HTMLInputElement> {
  const input = document.querySelector<HTMLInputElement>(selector);
  if (!input) throw new Error(`Feld nicht gefunden: ${selector}`);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
  if (!setter) throw new Error(`Kein value-Setter fuer ${selector}`);
  await act(async () => {
    setter.call(input, wert);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  return input;
}

async function feldVerlassen(input: HTMLElement): Promise<void> {
  await act(async () => {
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  await warte();
}

async function standortWaehlen(text: string): Promise<void> {
  const input = document.querySelector<HTMLInputElement>("[aria-label='Standort']");
  if (!input?.closest(".ant-select")) throw new Error("Standort-Auswahl fehlt");
  await act(async () => {
    input.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
  await warte();
  const option = Array.from(document.body.querySelectorAll<HTMLElement>(".ant-select-item-option"))
    .find((element) => (element.textContent ?? "").includes(text));
  if (!option) throw new Error(`Standort nicht gefunden: ${text}`);
  await clickElement(option);
  await warte();
}

async function editorMounten(): Promise<void> {
  await mount(<ReferenzEditor geraet={EDITOR_WERTE} lagerorte={LAGERORT_OPTIONEN} />);
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.clearAllMocks();
  mocks.loeschProps = null;
  mocks.geraetSpeichern.mockResolvedValue({ ok: true, wert: { id: "bz-1" } });
  mocks.setGeraetAktiv.mockResolvedValue({ ok: true });
  mocks.pruefeLoeschbar.mockResolvedValue({ ok: true, wert: { loeschbar: true } });
  mocks.loescheElement.mockResolvedValue({ ok: true });
  mocks.deaktiviereElement.mockResolvedValue({ ok: true });

  t = migrierteTestDb("lagerbuch-bz-detail-seite-");
  t.db.insert(lagerorte).values({
    id: "rtw-1",
    name: "RTW 1",
    typ: "fahrzeug",
    kennung: "UE-RK 1234",
    // ⚠️ EINE TASCHE, UND DAS IST DER FALL DES BEFUNDS (DRK-309,
    // Reviewrunde 15): das BZ-Geraet liegt in einer Tasche, und die
    // Detailseite sagte bis hierher nur „RTW 1" — waehrend die
    // Uebersicht davor die Art laengst nennt.
    einheitenart: "tasche" as const,
    aktiv: true,
  }).run();
  t.db.insert(bzGeraete).values({
    ...EDITOR_WERTE,
    aktiv: true,
    createdAt: NOW,
  }).run();
  t.db.insert(bzKontrollen).values([
    kontrolle({
      id: "k-neu",
      ts: new Date("2026-08-06T12:00:00Z"),
      refSnapshot: null,
      kommentar: "Kommentar sichtbar",
    }),
    kontrolle({
      id: "k-alt",
      ts: new Date("2026-07-07T12:00:00Z"),
      refSnapshot: JSON.stringify({
        level1Min: 30,
        level1Max: 70,
        level2Min: 200,
        level2Max: 400,
      }),
      kommentar: null,
    }),
    kontrolle({
      id: "k-kaputt",
      ts: new Date("2026-06-07T12:00:00Z"),
      refSnapshot: "{kaputt",
      kommentar: null,
    }),
  ]).run();
});

afterEach(async () => {
  await unmount();
  t.schliessen();
  vi.useRealTimers();
});

describe("BZ-Geräteblatt als Server Component", () => {
  it("zeigt vier KPIs, äußere Wege und nur primitive Editor-Daten", () => {
    const seite = bzGeraetInhalt(t.db, "bz-1", NOW);
    const kacheln = elementeVomTyp(seite, Kachel);
    expect(kacheln).toHaveLength(4);
    expect(kacheln.map((element) => (element.props as { beschriftung: ReactNode }).beschriftung))
      .toEqual(["Nächste Kontrolle", "Letzte Kontrolle", "Ø Akku (3 Wechsel)", "Status / Standort"]);
    expect(kacheln.map((element) => textVon(
      (element.props as { zahl: ReactNode }).zahl,
    ))).toEqual([
      "06.09. 14:00",
      "06.08. 14:00",
      "30 Tage",
      "AktivRTW 1 · Tasche · UE-RK 1234",
    ]);
    expect(kacheln.map((element) => (element.props as { ton?: string }).ton))
      .toEqual(["ok", "ok", undefined, "ok"]);

    const editor = elementeVomTyp(seite, ReferenzEditor)[0];
    const editorProps = editor.props as {
      geraet: BzEditorWerte;
      lagerorte: unknown[];
      zusatz: ReactNode;
    };
    expect(editorProps.geraet).toEqual(EDITOR_WERTE);
    expect(enthaeltDate({ geraet: editorProps.geraet, lagerorte: editorProps.lagerorte }))
      .toBe(false);

    /*
     * IDA-239 — „Kontrolle erfassen" ist die EINE Hauptaktion im Kopf; Status
     * und Löschen stehen bei den Stammdaten, nicht mehr daneben.
     */
    const kopf = elementeVomTyp(seite, SeitenKopf)[0];
    const zurueck = (kopf.props as {
      zurueck?: { titel: string; href: string };
    }).zurueck;
    expect(zurueck).toEqual({ titel: "BZ-Geräte", href: "/verwaltung/bz" });
    const aktionen = (kopf.props as { aktionen: ReactNode }).aktionen;
    const [kontrolle] = elementeVomTyp(aktionen, LinkKnopf);
    expect(kontrolle.props).toMatchObject({
      href: "/verwaltung/bz/bz-1/kontrolle",
      primaer: true,
    });
    expect(textVon(kontrolle)).toBe("Kontrolle erfassen");
    expect(elementeVomTyp(aktionen, BzAktivToggle)).toHaveLength(0);
    const status = elementeVomTyp(editorProps.zusatz, BzAktivToggle)[0];
    expect(status.props).toEqual({ id: "bz-1", name: "Accu-Chek A", aktiv: true });
  });

  it("stellt das Logbuch vor die Stammdaten, eine laufende Beachtung vor das Logbuch", () => {
    const reihenfolge = (seite: ReactNode) => (seite as ReactElement<{ children: ReactNode[] }>)
      .props.children
      .flat()
      .filter(isValidElement)
      .map((element) => element.type === Card
        ? (element.props as { title: string }).title
        : element.type === BeachtungEditor ? "Beachtung"
          : element.type === ReferenzEditor ? "Stammdaten"
            : element.type === SeitenKopf ? "Kopf" : "Kacheln");

    expect(reihenfolge(bzGeraetInhalt(t.db, "bz-1", NOW))).toEqual([
      "Kopf", "Kacheln", "Logbuch der Kontrollen", "Beachtung", "Stammdaten",
    ]);
    t.sqlite.prepare(
      "update bz_geraete set beachtung_hinweis = 'Display flackert', beachtung_seit = 1 where id = 'bz-1'",
    ).run();
    expect(reihenfolge(bzGeraetInhalt(t.db, "bz-1", NOW))).toEqual([
      "Kopf", "Kacheln", "Beachtung", "Logbuch der Kontrollen", "Stammdaten",
    ]);
  });

  it("bereitet ein rekursiv JSON-sicheres Logbuch-DTO aus refDamals vor", () => {
    const seite = bzGeraetInhalt(t.db, "bz-1", NOW);
    const tabelle = elementeVomTyp(seite, BzLogbuchTabelle)[0];
    const props = tabelle.props as { zeilen: BzLogbuchAnzeigeZeile[] };

    expect(props.zeilen.map((zeile) => zeile.id)).toEqual([
      "k-neu",
      "k-alt",
      "k-kaputt",
    ]);
    // `zeitpunktIso` ist der Rohwert, ueber den die Zeitspalte sortiert — eine
    // JSON-sichere Zeichenkette, kein `Date`; „TT.MM. HH:MM" ordnete als
    // Zeichenkette den 2. Oktober vor den 14. September.
    expect(props.zeilen.every((zeile) => (
      Object.keys(zeile).sort().join(",")
      === "akkuText,akkuTon,ergebnisText,ergebnisTon,id,kommentarText,"
      + "level1MaxDamals,level1MinDamals,level1Ton,level1Wert,"
      + "level2MaxDamals,level2MinDamals,level2Ton,level2Wert,"
      + "storniertText,verbrauchText,werText,zeitpunktIso,zeitpunktText"
    ))).toBe(true);
    expect(istRekursivJsonSicher(props.zeilen)).toBe(true);
    expect(enthaeltDate(props.zeilen)).toBe(false);

    const alt = props.zeilen.find((zeile) => zeile.id === "k-alt")!;
    expect(alt).toMatchObject({
      zeitpunktText: "07.07. 14:00",
      ergebnisText: "bestanden",
      ergebnisTon: "ok",
      level1Wert: 50,
      level1Ton: "ok",
      level1MinDamals: 30,
      level1MaxDamals: 70,
      level2Wert: 300,
      level2Ton: "ok",
      level2MinDamals: 200,
      level2MaxDamals: 400,
      verbrauchText: "12 Sticks / 8 Lanzetten · Kompresse 2027-01",
      akkuText: "gewechselt",
      akkuTon: "gelb",
      werText: "System",
      kommentarText: null,
      storniertText: null,
    });
    const ohneSnapshot = props.zeilen.find((zeile) => zeile.id === "k-neu")!;
    const kaputt = props.zeilen.find((zeile) => zeile.id === "k-kaputt")!;
    expect(ohneSnapshot).toMatchObject({
      level1MinDamals: "?",
      level1MaxDamals: "?",
      kommentarText: "Kommentar sichtbar",
    });
    expect(kaputt).toMatchObject({
      level2MinDamals: "?",
      level2MaxDamals: "?",
    });
  });

  it("macht den 100er-Deckel bedingt sichtbar", () => {
    for (let i = 0; i < BZ_LOGBUCH_GRENZE - 2; i++) {
      t.db.insert(bzKontrollen).values({
        ...kontrolle({
          id: `deckel-${String(i).padStart(3, "0")}`,
          ts: new Date("2026-08-07T10:00:00Z"),
          refSnapshot: null,
          kommentar: null,
        }),
        batterieGewechselt: false,
      }).run();
    }
    const seite = bzGeraetInhalt(t.db, "bz-1", NOW);
    expect(textVon(seite)).toContain(`Neueste ${BZ_LOGBUCH_GRENZE} von mehr Einträgen`);
  });

  it("nennt ohne Deckel exakt die sichtbare Eintragszahl", () => {
    const seite = bzGeraetInhalt(t.db, "bz-1", NOW);
    expect(textVon(seite)).toContain("3 Einträge");
    expect(textVon(seite)).not.toContain(`Neueste ${BZ_LOGBUCH_GRENZE}`);
  });

  /**
   * IDA-379 — eine juengere NICHT bestandene Kontrolle verschiebt „Nächste
   * Kontrolle" nicht, und eine stornierte zaehlt nicht als „Letzte Kontrolle".
   */
  it("rechnet die Kacheln an nicht bestandenen und stornierten Kontrollen vorbei", () => {
    t.db.insert(bzKontrollen).values([
      { ...kontrolle({ id: "k-nb", ts: new Date("2026-08-07T08:00:00Z"), refSnapshot: null, kommentar: null }),
        bestanden: false, batterieGewechselt: false },
      { ...kontrolle({ id: "k-st", ts: new Date("2026-08-07T09:00:00Z"), refSnapshot: null, kommentar: null }),
        batterieGewechselt: false },
    ]).run();
    t.sqlite.prepare(
      "update bz_kontrollen set storniert_at = 1786095000, storniert_von = 'test' where id = 'k-st'",
    ).run();

    const seite = bzGeraetInhalt(t.db, "bz-1", NOW);
    const kacheln = elementeVomTyp(seite, Kachel);
    expect(kacheln.slice(0, 2).map((element) => textVon(
      (element.props as { zahl: ReactNode }).zahl,
    ))).toEqual(["06.09. 14:00", "07.08. 10:00"]);
    expect(kacheln.slice(0, 2).map((element) => (element.props as { ton?: string }).ton))
      .toEqual(["ok", "rot"]);

    const zeilen = (elementeVomTyp(seite, BzLogbuchTabelle)[0].props as {
      zeilen: BzLogbuchAnzeigeZeile[];
    }).zeilen;
    expect(zeilen.map((zeile) => [zeile.id, zeile.storniertText])).toEqual([
      ["k-st", "storniert 07.08. 11:30 · test"],
      ["k-nb", null],
      ["k-neu", null],
      ["k-alt", null],
      ["k-kaputt", null],
    ]);
  });

  it("liefert für eine unbekannte ID notFound", () => {
    expect(() => bzGeraetInhalt(t.db, "fehlt", NOW)).toThrow("NEXT_NOT_FOUND");
  });

  it("exportiert force-dynamic", () => {
    expect(dynamic).toBe("force-dynamic");
  });
});

/**
 * IDA-239 — DIE REFERENZ IST EIN LESEMODUS MIT „BEARBEITEN". Vorher speicherte
 * jedes Feld beim Verlassen bzw. nach 400 ms; jetzt schreibt erst „Speichern"
 * alle zehn Felder auf einmal, und „Abbrechen" verwirft.
 */
describe("ReferenzEditor", () => {
  function knopf(text: string): HTMLButtonElement {
    const treffer = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
      .find((element) => (element.textContent ?? "").trim() === text);
    if (!treffer) throw new Error(`Knopf nicht gefunden: ${text}`);
    return treffer;
  }

  async function bearbeiten(): Promise<void> {
    await clickElement(knopf("Bearbeiten"));
    await warte();
  }

  async function speichern(): Promise<void> {
    await clickElement(knopf("Speichern"));
    await warte();
  }

  it("liest zuerst und öffnet alle zehn Felder erst mit „Bearbeiten“", async () => {
    await editorMounten();
    expect(document.querySelectorAll("input")).toHaveLength(0);
    const liste = document.querySelector("[data-rolle='stammdaten-liste']")?.textContent ?? "";
    for (const wert of ["Accu-Chek A", "1234567890128", "RTW 1 · Fahrzeug · MS-1", "LOT-NEU",
      "Level 1 · 40–60", "Level 2 · 250–350"]) {
      expect(liste, wert).toContain(wert);
    }

    await bearbeiten();
    for (const label of [
      "Name",
      "Barcode",
      "Standort",
      "Streifen-Lot",
      "Level-1-Bezeichnung",
      "Level-1-Untergrenze",
      "Level-1-Obergrenze",
      "Level-2-Bezeichnung",
      "Level-2-Untergrenze",
      "Level-2-Obergrenze",
    ]) {
      expect(document.querySelector(`[aria-label='${label}']`), label).not.toBeNull();
    }
    expect(document.querySelector(".ant-form-item")).toBeNull();
    expect(optionTrifft("RTW", { label: "RTW 1", keywords: "UE-RK 1234" })).toBe(true);
    expect(optionTrifft("Hand", { label: "RTW 1", keywords: "UE-RK 1234" })).toBe(false);
  });

  it("speichert weder beim Verlassen noch nach Zeit, sondern erst mit „Speichern“", async () => {
    await editorMounten();
    await bearbeiten();
    const name = await feldSetzen("[aria-label='Name']", "  Accu-Chek Neu ");
    await feldVerlassen(name);
    await feldSetzen("[aria-label='Level-1-Untergrenze']", "41");
    await act(async () => { vi.advanceTimersByTime(1000); });
    await standortWaehlen("Handlager");
    expect(mocks.geraetSpeichern).not.toHaveBeenCalled();

    await speichern();
    expect(mocks.geraetSpeichern).toHaveBeenCalledTimes(1);
    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({
      ...EDITOR_WERTE,
      name: "Accu-Chek Neu",
      level1Min: 41,
      lagerortId: "handlager",
    });
    // Nach dem Erfolg wieder der Lesemodus.
    expect(document.querySelector("[aria-label='Name']")).toBeNull();
  });

  it.each([
    ["Barcode", "barcode", "9999999999999"],
    ["Streifen-Lot", "streifenLot", "LOT-ANDERS"],
    ["Level-1-Bezeichnung", "level1Label", "Kontrolle niedrig"],
    ["Level-2-Bezeichnung", "level2Label", "Kontrolle hoch"],
  ] as const)("bindet das Textfeld %s an %s", async (label, feld, wert) => {
    await editorMounten();
    await bearbeiten();
    await feldSetzen(`[aria-label='${label}']`, wert);
    await speichern();
    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({ ...EDITOR_WERTE, [feld]: wert });
  });

  it.each([
    ["Level-1-Untergrenze", "level1Min", "41", 41],
    ["Level-1-Obergrenze", "level1Max", "61", 61],
    ["Level-2-Untergrenze", "level2Min", "251", 251],
    ["Level-2-Obergrenze", "level2Max", "351", 351],
  ] as const)("bindet das Zahlenfeld %s an %s", async (label, feld, eingabe, wert) => {
    await editorMounten();
    await bearbeiten();
    await feldSetzen(`[aria-label='${label}']`, eingabe);
    await speichern();
    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({ ...EDITOR_WERTE, [feld]: wert });
  });

  it("normalisiert leere optionale Felder im vollständigen Payload zu undefined", async () => {
    const leer: BzEditorWerte = {
      ...EDITOR_WERTE,
      barcode: null,
      fachLabel: null,
      streifenLot: null,
      level1Label: null,
      level1Min: null,
      level1Max: null,
      level2Label: null,
      level2Min: null,
      level2Max: null,
    };
    await mount(<ReferenzEditor geraet={leer} lagerorte={LAGERORT_OPTIONEN} />);
    expect(document.querySelector("[data-rolle='stammdaten-liste']")?.textContent)
      .toContain("–");
    await bearbeiten();
    await feldSetzen("[aria-label='Name']", "Accu-Chek Leer");
    await feldSetzen("[aria-label='Barcode']", "   ");
    await speichern();

    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({
      id: "bz-1",
      name: "Accu-Chek Leer",
      barcode: undefined,
      lagerortId: "rtw-1",
      fachLabel: undefined,
      streifenLot: undefined,
      level1Label: undefined,
      level1Min: undefined,
      level1Max: undefined,
      level2Label: undefined,
      level2Min: undefined,
      level2Max: undefined,
    });
  });

  it("verwirft mit „Abbrechen“ und beginnt beim nächsten Bearbeiten beim Serverstand", async () => {
    await editorMounten();
    await bearbeiten();
    await feldSetzen("[aria-label='Name']", "verworfen");
    await clickElement(knopf("Abbrechen"));
    await warte();
    expect(mocks.geraetSpeichern).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("verworfen");

    await bearbeiten();
    expect(document.querySelector<HTMLInputElement>("[aria-label='Name']")?.value)
      .toBe("Accu-Chek A");
  });

  it("zeigt im Lesemodus neue Serverwerte derselben Geräte-ID", async () => {
    await editorMounten();
    await rerender(
      <ReferenzEditor
        geraet={{ ...EDITOR_WERTE, name: "Contour Next", barcode: "9876543210987" }}
        lagerorte={LAGERORT_OPTIONEN}
      />,
    );
    const liste = document.querySelector("[data-rolle='stammdaten-liste']")?.textContent ?? "";
    expect(liste).toContain("Contour Next");
    expect(liste).toContain("9876543210987");
  });

  /**
   * Der Satz AUS DER ACTION, nicht die Modulkonstante: `payload()` schickt alle
   * zehn Felder, eine Barcode-Kollision lässt sonst jedes Speichern scheitern,
   * ohne dass jemand den Grund erfährt. Und das Getippte bleibt stehen.
   */
  it("zeigt bei ok:false den Satz der Action und bleibt im Bearbeiten", async () => {
    mocks.geraetSpeichern.mockResolvedValueOnce({
      ok: false,
      fehler: "Barcode ist bereits vergeben.",
    });
    await editorMounten();
    await bearbeiten();
    await feldSetzen("[aria-label='Barcode']", "9999999999999");
    await speichern();

    expect(document.body.textContent).toContain("Barcode ist bereits vergeben.");
    expect(document.querySelector<HTMLInputElement>("[aria-label='Barcode']")?.value)
      .toBe("9999999999999");
  });

  it("zeigt beim Wurf den festen Satz statt des Grundes", async () => {
    mocks.geraetSpeichern.mockRejectedValueOnce(new Error("Pfad geheim"));
    await editorMounten();
    await bearbeiten();
    await speichern();

    expect(document.body.textContent).toContain("Das BZ-Gerät konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    expect(document.body.textContent).not.toContain("Pfad geheim");
  });
});

describe("BzAktivToggle", () => {
  it("übernimmt eine erfolgreiche Statusänderung", async () => {
    await mount(<BzAktivToggle id="bz-1" name="Accu-Chek A" aktiv />);
    const schalter = document.querySelector<HTMLElement>("[role='switch']");
    if (!schalter) throw new Error("Aktiv-Schalter fehlt");
    await clickElement(schalter);
    await warte();

    expect(mocks.setGeraetAktiv).toHaveBeenCalledWith({ id: "bz-1", aktiv: false });
    expect(schalter.getAttribute("aria-checked")).toBe("false");
    expect(document.body.textContent).toContain("Inaktiv");
  });

  it("schaltet ein inaktives Gerät in der Gegenrichtung aktiv", async () => {
    await mount(<BzAktivToggle id="bz-1" name="Accu-Chek A" aktiv={false} />);
    const schalter = document.querySelector<HTMLElement>("[role='switch']");
    if (!schalter) throw new Error("Aktiv-Schalter fehlt");
    await clickElement(schalter);
    await warte();

    expect(mocks.setGeraetAktiv).toHaveBeenCalledWith({ id: "bz-1", aktiv: true });
    expect(schalter.getAttribute("aria-checked")).toBe("true");
    expect(document.body.textContent).toContain("Aktiv");
  });

  it("behält bei fehlgeschlagener Statusänderung den Zustand und zeigt einen festen Fehler", async () => {
    mocks.setGeraetAktiv.mockResolvedValueOnce({ ok: false, fehler: "interne Einzelheit" });
    await mount(<BzAktivToggle id="bz-1" name="Accu-Chek A" aktiv />);
    const schalter = document.querySelector<HTMLElement>("[role='switch']");
    if (!schalter) throw new Error("Aktiv-Schalter fehlt");
    await clickElement(schalter);
    await warte();

    expect(mocks.setGeraetAktiv).toHaveBeenCalledWith({ id: "bz-1", aktiv: false });
    expect(schalter.getAttribute("aria-checked")).toBe("true");
    expect(document.body.textContent).toContain("Der Status des BZ-Geräts konnte nicht geändert werden. Versuch es bitte noch einmal.");
    expect(document.body.textContent).not.toContain("interne Einzelheit");
  });

  it("verdrahtet die echte Lösch-API, lehnt fest ab und navigiert nur nach Erfolg", async () => {
    await mount(<BzAktivToggle id="bz-1" name="Accu-Chek A" aktiv />);
    const props = mocks.loeschProps;
    if (!props) throw new Error("LoeschButton-Props fehlen");
    expect(props.name).toBe("Accu-Chek A");
    expect(props.typLabel).toBe("BZ-Gerät");

    const pruefung = {
      loeschbar: false,
      grund: "Kontrollen vorhanden",
      kannDeaktivieren: true,
    };
    mocks.pruefeLoeschbar.mockResolvedValueOnce({ ok: true, wert: pruefung });
    await expect(props.pruefen()).resolves.toEqual(pruefung);
    expect(mocks.pruefeLoeschbar).toHaveBeenCalledWith("bzGeraet", "bz-1");

    mocks.pruefeLoeschbar.mockResolvedValueOnce({ ok: false, fehler: "intern" });
    await expect(props.pruefen()).resolves.toEqual({
      loeschbar: false,
      grund: "Ob sich das löschen lässt, konnte nicht geprüft werden. Versuch es bitte noch einmal.",
      kannDeaktivieren: false,
    });
    expect(mocks.pruefeLoeschbar).toHaveBeenCalledWith("bzGeraet", "bz-1");

    mocks.loescheElement.mockResolvedValueOnce({ ok: false, fehler: "intern" });
    await expect(props.onLoeschen()).rejects.toThrow("Das BZ-Gerät konnte nicht gelöscht werden. Versuch es bitte noch einmal.");
    expect(mocks.push).not.toHaveBeenCalled();

    mocks.loescheElement.mockResolvedValueOnce({ ok: true });
    await props.onLoeschen();
    expect(mocks.loescheElement).toHaveBeenLastCalledWith("bzGeraet", "bz-1");
    expect(mocks.push).toHaveBeenCalledWith("/verwaltung/bz");

    mocks.deaktiviereElement.mockResolvedValueOnce({ ok: false, fehler: "intern" });
    await expect(props.onDeaktivieren?.()).rejects.toThrow(
      "Das BZ-Gerät konnte nicht deaktiviert werden. Versuch es bitte noch einmal.",
    );
    expect(mocks.push).toHaveBeenCalledTimes(1);

    mocks.deaktiviereElement.mockResolvedValueOnce({ ok: true });
    await props.onDeaktivieren?.();
    expect(mocks.deaktiviereElement).toHaveBeenLastCalledWith("bzGeraet", "bz-1");
    expect(mocks.push).toHaveBeenLastCalledWith("/verwaltung/bz");
    expect(mocks.push).toHaveBeenCalledTimes(2);
  });
});
