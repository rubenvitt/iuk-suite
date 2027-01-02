// @vitest-environment jsdom

import { act, isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickElement,
  mount,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import { bzGeraete, bzKontrollen, lagerorte } from "../../../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../../../_db/testdb";
import { BZ_LOGBUCH_GRENZE } from "../../../../_lib/grenzen";
import { Dienst } from "../../../../_ui/Dienst";
import { LinkKnopf } from "../../../../_ui/LinkKnopf";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { BeachtungEditor } from "./BeachtungEditor";
import { Kontrollen, type KontrolleAnzeige } from "./Kontrollen";
import {
  ReferenzEditor,
  type BzEditorWerte,
} from "./ReferenzEditor";
import { bzGeraetInhalt, dynamic } from "./page";

const mocks = vi.hoisted(() => ({
  geraetSpeichern: vi.fn(),
  kontrolleStornieren: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("../../../../_actions/bz", () => ({
  geraetSpeichern: (...args: unknown[]) => mocks.geraetSpeichern(...args),
  setGeraetAktiv: vi.fn(),
  kontrolleStornieren: (...args: unknown[]) => mocks.kontrolleStornieren(...args),
}));

vi.mock("../../../../_actions/loeschen", () => ({
  pruefeLoeschbar: vi.fn(),
  loescheElement: vi.fn(),
  deaktiviereElement: vi.fn(),
}));

const NOW = new Date("2026-08-07T12:00:00Z");
const EDITOR_WERTE: BzEditorWerte = {
  id: "bz-1",
  fachLabel: "Fach 1",
  name: "Accu-Chek A",
  barcode: "1234567890128",
  hiorgId: "123K00042",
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

const pillen = (name: string) => Array.from(document.querySelectorAll<HTMLElement>(`[role='group'][aria-label='${name}'] button`));
const gewaehlt = (name: string) => pillen(name).filter((p) => p.getAttribute("aria-pressed") === "true").map((p) => p.textContent);

async function pille(name: string, text: string): Promise<void> {
  await clickElement(pillen(name).find((p) => p.textContent === text)!);
  await warte();
}

async function editorMounten(): Promise<void> {
  await mount(<ReferenzEditor geraet={EDITOR_WERTE} lagerorte={LAGERORT_OPTIONEN} faecher={{ "rtw-1": ["Fach 1", "Fach 2"] }} />);
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.clearAllMocks();
  mocks.kontrolleStornieren.mockResolvedValue({ ok: true });
  mocks.geraetSpeichern.mockResolvedValue({ ok: true, wert: { id: "bz-1" } });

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
  const kopf = (seite: ReactNode) => elementeVomTyp(seite, SeitenKopf)[0]!.props as {
    beschreibung: string; zurueck: unknown; aktionen: ReactNode;
  };
  const kontrollen = (seite: ReactNode) => elementeVomTyp(seite, Kontrollen)[0]!.props as { zeilen: KontrolleAnzeige[]; mehr: boolean };

  it("sagt im Kopf, was ansteht, und reicht nur primitive Editor-Daten weiter", () => {
    const seite = bzGeraetInhalt(t.db, "bz-1", NOW);
    expect(kopf(seite).beschreibung).toBe("nächste Kontrolle 06.09. 14:00, ein Akku hält 30 Tage");
    // IDA-559
    expect(kopf(bzGeraetInhalt(t.db, "bz-1", NOW, { akten: new Map(), offen: new Set(["bz-1"]) })).beschreibung).toMatch(/, Wartung muss noch bestätigen$/);
    expect(kopf(seite).zurueck).toEqual({ titel: "Blutzucker", href: "/verwaltung/bz" });

    const editor = elementeVomTyp(seite, ReferenzEditor)[0]!.props as { geraet: BzEditorWerte; lagerorte: unknown[]; faecher: unknown };
    expect(editor.geraet).toEqual(EDITOR_WERTE);
    expect(enthaeltDate(editor)).toBe(false);

    const [kontrolleKnopf] = elementeVomTyp(kopf(seite).aktionen, LinkKnopf);
    expect(kontrolleKnopf!.props).toMatchObject({ href: "/verwaltung/bz/bz-1/kontrolle", primaer: true, children: "Kontrolle" });
    expect(elementeVomTyp(kopf(seite).aktionen, Dienst)[0]!.props)
      .toEqual({ art: "bzGeraet", id: "bz-1", name: "Accu-Chek A", aktiv: true });
  });

  it("nennt ein stillgelegtes Gerät zuerst so und reicht die Beachtung durch", () => {
    t.sqlite.prepare(
      "update bz_geraete set aktiv = 0, beachtung_hinweis = 'Display flackert', beachtung_seit = 1 where id = 'bz-1'",
    ).run();
    const seite = bzGeraetInhalt(t.db, "bz-1", NOW);
    expect(kopf(seite).beschreibung).toMatch(/^außer Dienst, /);
    expect(elementeVomTyp(seite, BeachtungEditor)[0]!.props).toMatchObject({ geraetId: "bz-1", hinweis: "Display flackert" });
  });

  it("zeigt je Kontrolle den Bereich von damals, nicht den heutigen", () => {
    const { zeilen, mehr } = kontrollen(bzGeraetInhalt(t.db, "bz-1", NOW));
    expect(mehr).toBe(false);
    expect(zeilen.map((zeile) => zeile.id)).toEqual(["k-neu", "k-alt", "k-kaputt"]);
    expect(istRekursivJsonSicher(zeilen)).toBe(true);

    expect(zeilen[1]).toEqual({
      id: "k-alt", wann: "07.07. 14:00", bestanden: true, wer: "System",
      level1: { wert: 50, imBereich: true, damals: "30–70" },
      level2: { wert: 300, imBereich: true, damals: "200–400" },
      verbrauch: "12 Sticks, 8 Lanzetten, Kompresse 2027-01", akku: true, kommentar: null, storniert: null,
    });
    // Ohne oder mit kaputtem Schnappschuss ist der Bereich unbekannt, nicht der heutige.
    expect(zeilen[0]).toMatchObject({ level1: { damals: "?–?" }, kommentar: "Kommentar sichtbar" });
    expect(zeilen[2]).toMatchObject({ level2: { damals: "?–?" } });
  });

  it("sagt, wenn es mehr Kontrollen gibt als gezeigt", () => {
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
    const { zeilen, mehr } = kontrollen(bzGeraetInhalt(t.db, "bz-1", NOW));
    expect(zeilen).toHaveLength(BZ_LOGBUCH_GRENZE);
    expect(mehr).toBe(true);
  });

  /** IDA-379 — eine jüngere NICHT bestandene oder stornierte Kontrolle verschiebt die nächste nicht. */
  it("rechnet die nächste Kontrolle an nicht bestandenen und stornierten vorbei", () => {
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
    expect(kopf(seite).beschreibung).toContain("nächste Kontrolle 06.09. 14:00");
    expect(kontrollen(seite).zeilen.map((zeile) => [zeile.id, zeile.storniert])).toEqual([
      ["k-st", "07.08. 11:30, test"],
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

describe("Kontrollen", () => {
  const ZEILE: KontrolleAnzeige = {
    id: "k-1", wann: "07.08. 10:00", bestanden: true, wer: "System",
    level1: { wert: 50, imBereich: true, damals: "40–60" }, level2: null,
    verbrauch: "2 Sticks, 1 Lanzetten", akku: false, kommentar: null, storniert: null,
  };
  const ZEILEN: KontrolleAnzeige[] = [
    ZEILE,
    { ...ZEILE, id: "k-2", wann: "06.08. 10:00", bestanden: false, level1: { wert: 90, imBereich: false, damals: "40–60" } },
    { ...ZEILE, id: "k-3", wann: "05.08. 10:00", storniert: "05.08. 11:00, Beispiel" },
  ];
  const ids = () => Array.from(document.querySelectorAll("[data-zeile]")).map((z) => z.getAttribute("data-zeile"));
  const blatt = () => document.querySelector<HTMLElement>(".ant-drawer-body");
  const oeffnen = (id: string) => clickElement(document.querySelector<HTMLElement>(`[data-zeile='${id}'] button`)!);

  it("filtert nach Ergebnis, eine stornierte zählt weder als bestanden noch als nicht bestanden", async () => {
    await mount(<Kontrollen zeilen={ZEILEN} mehr={false} />);
    for (const [wahl, erwartet] of [
      ["Alle", ["k-1", "k-2", "k-3"]], ["Bestanden", ["k-1"]], ["Nicht bestanden", ["k-2"]], ["Storniert", ["k-3"]],
    ] as const) {
      await pille("Ergebnis", wahl);
      expect(ids(), wahl).toEqual(erwartet);
    }
  });

  it("bietet den Filter nur an, wenn es etwas zu unterscheiden gibt", async () => {
    await mount(<Kontrollen zeilen={[ZEILE]} mehr={false} />);
    expect(pillen("Ergebnis")).toHaveLength(0);
  });

  it("storniert erst nach der Nachfrage, und eine stornierte nicht noch einmal", async () => {
    await mount(<Kontrollen zeilen={ZEILEN} mehr={false} />);
    await oeffnen("k-2");
    expect(blatt()?.textContent).toContain("damals 40–60");
    const stornieren = () => Array.from(blatt()?.querySelectorAll<HTMLElement>("button") ?? []).find((b) => b.textContent === "Stornieren");
    await clickElement(stornieren()!);
    expect(mocks.kontrolleStornieren).not.toHaveBeenCalled();
    await clickElement(document.querySelector<HTMLElement>(".ant-popconfirm .ant-btn-primary")!);
    await warte();
    expect(mocks.kontrolleStornieren).toHaveBeenCalledWith({ kontrolleId: "k-2" });

    await unmount();
    await mount(<Kontrollen zeilen={ZEILEN} mehr={false} />);
    await oeffnen("k-3");
    expect(blatt()?.textContent).toContain("05.08. 11:00, Beispiel");
    expect(stornieren()).toBeUndefined();
  });
});

/** Alle Felder stehen offen da; geschrieben wird erst mit „Speichern“, dann alles auf einmal. */
describe("ReferenzEditor", () => {
  async function speichern(): Promise<void> {
    await clickElement(Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) => b.textContent === "Speichern")!);
    await warte();
  }
  const feld = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label='${label}']`);

  it("zeigt alle Felder mit den gespeicherten Werten", async () => {
    await editorMounten();
    expect(gewaehlt("Standort")).toEqual(["RTW 1"]);
    expect(gewaehlt("Fach")).toEqual(["Fach 1"]);
    expect(["Name", "Barcode", "Streifen-Lot", "Level 1", "Level 1 von", "Level 1 bis", "Level 2", "Level 2 von", "Level 2 bis"]
      .map((label) => feld(label)?.value)).toEqual([
      "Accu-Chek A", "1234567890128", "LOT-NEU", "Level 1", "40", "60", "Level 2", "250", "350",
    ]);
  });

  it("speichert weder beim Verlassen noch nach Zeit, sondern erst mit „Speichern“", async () => {
    await editorMounten();
    await feldVerlassen(await feldSetzen("[aria-label='Name']", "  Accu-Chek Neu "));
    await feldSetzen("[aria-label='Level 1 von']", "41");
    await act(async () => { vi.advanceTimersByTime(1000); });
    await pille("Standort", "Handlager");
    expect(mocks.geraetSpeichern).not.toHaveBeenCalled();

    await speichern();
    expect(mocks.geraetSpeichern).toHaveBeenCalledTimes(1);
    // Ein anderer Standort hat andere Fächer, das alte reist nicht mit.
    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({
      ...EDITOR_WERTE, name: "Accu-Chek Neu", level1Min: 41, lagerortId: "handlager", fachLabel: undefined,
    });
    expect(document.querySelector("[role='status']")?.textContent).toBe("Gespeichert");
  });

  it("gibt beim Zurückwechseln des Standorts das gespeicherte Fach wieder", async () => {
    await editorMounten();
    await pille("Standort", "Handlager");
    expect(pillen("Fach")).toHaveLength(0);
    await pille("Standort", "RTW 1");
    expect(gewaehlt("Fach")).toEqual(["Fach 1"]);
    await pille("Fach", "Fach 2");
    await speichern();
    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({ ...EDITOR_WERTE, fachLabel: "Fach 2" });
  });

  it.each([
    ["Barcode", "barcode", "9999999999999", "9999999999999"],
    ["HiOrg-ID", "hiorgId", "123K12345", "123K12345"],
    ["Streifen-Lot", "streifenLot", "LOT-ANDERS", "LOT-ANDERS"],
    ["Level 1", "level1Label", "Kontrolle niedrig", "Kontrolle niedrig"],
    ["Level 2", "level2Label", "Kontrolle hoch", "Kontrolle hoch"],
    ["Level 1 von", "level1Min", "41", 41],
    ["Level 1 bis", "level1Max", "61", 61],
    ["Level 2 von", "level2Min", "251", 251],
    ["Level 2 bis", "level2Max", "351", 351],
  ] as const)("bindet das Feld %s an %s", async (label, name, eingabe, wert) => {
    await editorMounten();
    await feldSetzen(`[aria-label='${label}']`, eingabe);
    await speichern();
    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({ ...EDITOR_WERTE, [name]: wert });
  });

  it("schickt leere optionale Felder als undefined, die HiOrg-ID leer", async () => {
    const leer: BzEditorWerte = {
      ...EDITOR_WERTE, barcode: null, hiorgId: null, fachLabel: null, streifenLot: null,
      level1Label: null, level1Min: null, level1Max: null, level2Label: null, level2Min: null, level2Max: null,
    };
    await mount(<ReferenzEditor geraet={leer} lagerorte={LAGERORT_OPTIONEN} />);
    await feldSetzen("[aria-label='Name']", "Accu-Chek Leer");
    await feldSetzen("[aria-label='Barcode']", "   ");
    await speichern();

    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({
      id: "bz-1", name: "Accu-Chek Leer", lagerortId: "rtw-1", barcode: undefined, hiorgId: "", fachLabel: undefined, streifenLot: undefined,
      level1Label: undefined, level1Min: undefined, level1Max: undefined,
      level2Label: undefined, level2Min: undefined, level2Max: undefined,
    });
  });

  /** Der Satz AUS DER ACTION: eine Barcode-Kollision ließe sonst jedes Speichern scheitern, ohne dass jemand den Grund erfährt. */
  it("zeigt bei ok:false den Satz der Action und behält die Eingabe", async () => {
    mocks.geraetSpeichern.mockResolvedValueOnce({
      ok: false, fehler: "Barcode ist bereits vergeben.", feldFehler: { barcode: "Barcode ist bereits vergeben." },
    });
    await editorMounten();
    await feldSetzen("[aria-label='Barcode']", "9999999999999");
    await speichern();

    expect(document.querySelector("[role='alert']")?.textContent).toContain("Barcode ist bereits vergeben.");
    expect(feld("Barcode")?.getAttribute("aria-invalid")).toBe("true");
    expect(feld("Barcode")?.value).toBe("9999999999999");
  });

  it("zeigt beim Wurf den festen Satz statt des Grundes", async () => {
    mocks.geraetSpeichern.mockRejectedValueOnce(new Error("Pfad geheim"));
    await editorMounten();
    await speichern();

    expect(document.body.textContent).toContain("Das BZ-Gerät konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    expect(document.body.textContent).not.toContain("Pfad geheim");
  });
});
