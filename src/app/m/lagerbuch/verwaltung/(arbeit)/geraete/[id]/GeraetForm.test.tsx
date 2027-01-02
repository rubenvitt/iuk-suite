// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import {
  act,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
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
  submitForm,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import { geraete, lagerorte } from "../../../../_db/schema";
import { migrierteTestDb } from "../../../../_db/testdb";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import {
  GeraetForm,
  type GeraetInitial,
} from "./GeraetForm";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { Dienst } from "../../../../_ui/Dienst";

const mocks = vi.hoisted(() => ({
  geraetSpeichern: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));

vi.mock("../../../../_actions/geraete", () => ({
  geraetSpeichern: (...args: unknown[]) => mocks.geraetSpeichern(...args),
  setGeraetAktiv: vi.fn(),
}));

vi.mock("../../../../_actions/loeschen", () => ({
  pruefeLoeschbar: vi.fn(),
  loescheElement: vi.fn(),
  deaktiviereElement: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
  notFound: () => mocks.notFound(),
}));

const MEDIZIN: GeraetInitial = {
  id: "g-med",
  typ: "medizin",
  name: "Corpuls C3",
  barcode: "SN-1",
  hiorgId: "123K12345",
  lagerortId: "handlager",
  anmerkung: "Prüfkoffer",
  mtkFaellig: "2027-03-01",
  beschreibung: null,
  ablaufdatum: null,
  selbsttest: true,
  immerPruefen: true,
  fachLabel: null,
};

const OBJEKT: GeraetInitial = {
  id: "g-obj",
  typ: "objekt",
  name: "Spineboard",
  barcode: null,
  hiorgId: null,
  lagerortId: "rtw-1",
  anmerkung: null,
  mtkFaellig: null,
  beschreibung: "Mit Gurtspinne",
  ablaufdatum: "2028-04-05",
  selbsttest: false,
  immerPruefen: false,
  // IDA-441: auf einer Einheit liegt ein Gerät in einem Fach.
  fachLabel: "Heck",
};

const ORTE = [
  { id: "handlager", name: "Handlager", typ: "lager" as const,
    kennung: null, einheitenart: null },
  { id: "rtw-1", name: "RTW Nord", typ: "fahrzeug" as const,
    kennung: "MS-1", einheitenart: "fahrzeug" as const },
  // DRK-309: eine Tasche ohne Kennung — der Fall, den der Name nicht trägt.
  { id: "tasche-1", name: "Rucksack Betreuung", typ: "fahrzeug" as const,
    kennung: null, einheitenart: "tasche" as const },
];

const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);

beforeAll(() => {
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => (
    getComputedStyleOhnePseudo(element)
  ));
});

beforeEach(() => {
  // IDA-358: das Formular legt seine Werte auf dem Geraet ab.
  localStorage.clear();
  vergissFluechtig();
  vi.clearAllMocks();
  mocks.geraetSpeichern.mockResolvedValue({ ok: true, wert: { id: "g-med" } });
});

afterEach(async () => {
  await unmount();
});

afterAll(() => vi.restoreAllMocks());

async function warte(): Promise<void> {
  await act(async () => {
    await new Promise((fertig) => setTimeout(fertig, 0));
  });
}

async function warteAuf(pruefen: () => boolean, beschreibung: string): Promise<void> {
  for (let versuch = 0; versuch < 40; versuch += 1) {
    if (pruefen()) return;
    await warte();
  }
  throw new Error(`Nicht rechtzeitig sichtbar: ${beschreibung}`);
}

const pillen = (name: string) => queryAll(`[role='group'][aria-label='${name}'] button`);

function elementeVomTyp(wert: ReactNode, typ: unknown): ReactElement[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (!isValidElement(wert)) return [];
  const treffer = wert.type === typ ? [wert] : [];
  return [
    ...treffer,
    ...Object.values(wert.props as Record<string, ReactNode>)
      .flatMap((prop) => elementeVomTyp(prop, typ)),
  ];
}

function istRekursivJsonSicher(wert: unknown): boolean {
  if (wert === null || typeof wert === "string" || typeof wert === "boolean") return true;
  if (typeof wert === "number") return Number.isFinite(wert);
  if (Array.isArray(wert)) return wert.every(istRekursivJsonSicher);
  if (
    typeof wert !== "object"
    || wert instanceof Date
    || isValidElement(wert)
    || Object.getPrototypeOf(wert) !== Object.prototype
  ) return false;
  return Object.values(wert).every(istRekursivJsonSicher);
}

describe("GeraetForm — Felder und Typtrennung", () => {
  it("zeigt Klasse und Standort als Pillen, das Lager zuletzt", async () => {
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={ORTE} />);

    expect(pillen("Klasse").map((p) => p.textContent)).toEqual(["Medizinisches Gerät", "Objekt"]);
    expect(pillen("Standort").map((p) => [p.textContent, p.getAttribute("aria-pressed")])).toEqual([
      ["RTW Nord", "false"], ["Rucksack Betreuung", "false"], ["Handlager", "true"],
    ]);
  });

  /** `lagerorte.name` ist nicht eindeutig (DRK-309): gleiche Namen brauchen einen Zusatz, sonst hängt das Gerät am falschen Träger. */
  it("hält zwei gleich heißende Standorte auseinander", async () => {
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={[...ORTE, { ...ORTE[2]!, id: "tasche-2", name: "RTW Nord" }]} />);
    const namen = pillen("Standort").map((p) => p.textContent);
    expect(new Set(namen).size).toBe(4);
  });

  it("zeigt für Medizin nur MTK und nach Typwechsel nur die Objektfelder", async () => {
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={ORTE} />);
    expect(queryAll("input[aria-label='Nächste MTK']")).toHaveLength(1);
    expect(queryAll("input[aria-label='Ablaufdatum']")).toHaveLength(0);
    expect(queryAll("input[aria-label='Beschreibung']")).toHaveLength(0);

    await clickElement(pillen("Klasse")[1]!);
    expect(queryAll("input[aria-label='Nächste MTK']")).toHaveLength(0);
    expect(queryAll("input[aria-label='Ablaufdatum']")).toHaveLength(1);
    expect(queryAll("input[aria-label='Beschreibung']")).toHaveLength(1);
  });

  it("formatiert Tagesdaten inline und sendet nie typfremde Werte", async () => {
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={ORTE} />);
    await submitForm();
    await warteAuf(() => mocks.geraetSpeichern.mock.calls.length === 1, "Medizin-Payload");
    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({
      id: "g-med",
      typ: "medizin",
      name: "Corpuls C3",
      barcode: "SN-1",
      hiorgId: "123K12345",
      lagerortId: "handlager",
      anmerkung: "Prüfkoffer",
      mtkFaellig: "2027-03-01",
      beschreibung: undefined,
      ablaufdatum: undefined,
      selbsttest: true,
      immerPruefen: true,
    });
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("entfernt nach einem Typwechsel den unsichtbaren Altwert aus der Nutzlast", async () => {
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={ORTE} />);
    await clickElement(pillen("Klasse")[1]!);
    await submitForm();
    await warteAuf(() => mocks.geraetSpeichern.mock.calls.length === 1, "Wechsel-Payload");

    expect(mocks.geraetSpeichern).toHaveBeenCalledWith(expect.objectContaining({
      typ: "objekt",
      mtkFaellig: undefined,
    }));
  });

  it("sendet beim Objekt Beschreibung und tagesgenaues Ablaufdatum", async () => {
    await mount(<GeraetForm initial={OBJEKT} lagerorte={ORTE} />);
    await submitForm();
    await warteAuf(() => mocks.geraetSpeichern.mock.calls.length === 1, "Objekt-Payload");
    expect(mocks.geraetSpeichern).toHaveBeenCalledWith({
      id: "g-obj",
      typ: "objekt",
      name: "Spineboard",
      barcode: undefined,
      hiorgId: "",
      lagerortId: "rtw-1",
      anmerkung: undefined,
      mtkFaellig: undefined,
      beschreibung: "Mit Gurtspinne",
      ablaufdatum: "2028-04-05",
      selbsttest: false,
      immerPruefen: false,
      fachLabel: "Heck",
    });
  });
});

describe("GeraetForm — Action-Zustand", () => {
  it("sendet ohne Action-context-Warnung", async () => {
    const fehler = vi.spyOn(console, "error").mockImplementation(() => {});
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={ORTE} />);
    await submitForm();
    await warteAuf(() => mocks.geraetSpeichern.mock.calls.length === 1, "Action-Aufruf");
    expect(fehler.mock.calls.flat().join(" ")).not.toMatch(/action context/i);
    // IDA-358: gesendet wird ueber `useFormEntwurf`, nicht mehr ueber
    // `useActionState` — dessen Dispatch ausserhalb einer Transition war die
    // Quelle der Warnung, und es gibt ihn hier nicht mehr.
    expect(readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/geraete/[id]/GeraetForm.tsx",
      "utf8",
    )).not.toMatch(/useActionState/);
    fehler.mockRestore();
  });

  it("bindet nur bekannte Feldfehler, zeigt den allgemeinen Fehler und behält Werte", async () => {
    mocks.geraetSpeichern.mockResolvedValueOnce({
      ok: false,
      fehler: "Der Name fehlt. Wähl die Klasse des Geräts.",
      feldFehler: { name: "Der Name fehlt.", phantom: "Unsichtbar" },
    });
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={ORTE} />);
    await fill("input[aria-label='Bezeichnung']", "Bleibt stehen");
    await submitForm();

    await warteAuf(
      () => queryAll(".ant-form-item-explain-error").length > 0,
      "gebundener Feldfehler",
    );
    expect(query(".ant-form-item-explain-error").textContent)
      .toBe("Der Name fehlt.");
    expect(query(".ant-alert-warning").textContent)
      .toContain("Der Name fehlt. Wähl die Klasse des Geräts.");
    expect(document.body.textContent).not.toContain("Unsichtbar");
    expect(query<HTMLInputElement>("input[aria-label='Bezeichnung']").value)
      .toBe("Bleibt stehen");
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("IDA-358 — ein Reject laesst die Aenderung liegen: ‚Nicht gesendet', keine Details, Zustand bleibt", async () => {
    mocks.geraetSpeichern.mockRejectedValue(new Error("SQLITE intern und geheim"));
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={ORTE} />);
    await fill("input[aria-label='Bezeichnung']", "Bleibt auch");
    await submitForm();

    await warteAuf(() => queryAll("[data-rolle='entwurf-hinweis'][data-art='nicht-gesendet']").length === 1, "Statuszeile");
    expect(query("[data-rolle='entwurf-hinweis']").textContent).toMatch(/^Nicht gesendet\./);
    expect(document.body.textContent).not.toContain("SQLITE intern und geheim");
    expect(query<HTMLInputElement>("input[aria-label='Bezeichnung']").value)
      .toBe("Bleibt auch");
  });

  it("IDA-358 — eine ungespeicherte Aenderung steht nach dem Neuladen wieder da", async () => {
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={ORTE} />);
    await fill("input[aria-label='Bezeichnung']", "Noch nicht gespeichert");
    await unmount();
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={ORTE} />);
    await warte();
    expect(query<HTMLInputElement>("input[aria-label='Bezeichnung']").value).toBe("Noch nicht gespeichert");
    expect(queryAll("[data-rolle='entwurf-hinweis'][data-art='wiederhergestellt']")).toHaveLength(1);
    expect(mocks.geraetSpeichern).not.toHaveBeenCalled();
  });

  it("sperrt zwei synchrone Submit-Ereignisse bis zur Antwort", async () => {
    let fertig!: (wert: { ok: true; wert: { id: string } }) => void;
    mocks.geraetSpeichern.mockReturnValueOnce(new Promise((resolve) => { fertig = resolve; }));
    await mount(<GeraetForm initial={MEDIZIN} lagerorte={ORTE} />);
    const form = query<HTMLFormElement>("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await warte();

    expect(mocks.geraetSpeichern).toHaveBeenCalledTimes(1);
    expect(query("button[type='submit']").hasAttribute("disabled")).toBe(true);
    expect(readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/geraete/[id]/GeraetForm.tsx",
      "utf8",
    // IDA-358: die Sperre gegen den zweiten Aufruf sitzt seit dem Entwurf im
    // Kern (`useEntwurf`, ein Versuch zur Zeit); hier steht nur noch `sende`.
    )).toMatch(/entwurf\.sende\(/);
    await act(async () => { fertig({ ok: true, wert: { id: "g-med" } }); });
    await warte();
  });
});

describe("Geräteseite als RSC", () => {
  it("liefert force-dynamic, den Rueckweg im Seitenkopf und nur primitive Form-Props", async () => {
    const { dynamic, geraetSeitenInhalt } = await import("./page");
    const testDb = migrierteTestDb("lagerbuch-geraet-detail-");
    try {
      testDb.db.insert(lagerorte).values({
        id: "rtw-rsc",
        name: "RSC RTW",
        typ: "fahrzeug",
        kennung: "UE-RSC",
        aktiv: true,
      }).run();
      testDb.db.insert(geraete).values({
        id: "geraet-rsc",
        typ: "medizin",
        name: "RSC Defi",
        barcode: "RSC-1",
        lagerortId: "rtw-rsc",
        anmerkung: null,
        mtkFaellig: "2027-03-01",
        beschreibung: null,
        ablaufdatum: null,
        aktiv: true,
        createdAt: new Date("2026-08-07T10:00:00Z"),
      }).run();

      const inhalt = geraetSeitenInhalt(testDb.db, "geraet-rsc", new Date("2026-08-07"));
      const [kopf] = elementeVomTyp(inhalt, SeitenKopf);
      const [form] = elementeVomTyp(inhalt, GeraetForm);
      const [dienst] = elementeVomTyp(inhalt, Dienst);
      const zurueck = (kopf.props as {
        zurueck?: { titel: string; href: string };
      }).zurueck;
      expect(zurueck).toEqual({ titel: "Geräte", href: "/verwaltung/geraete" });
      expect(form.props).toEqual(expect.objectContaining({
        initial: expect.objectContaining({
          id: "geraet-rsc",
          name: "RSC Defi",
          mtkFaellig: "2027-03-01",
        }),
        lagerorte: expect.arrayContaining([
          expect.objectContaining({ id: "rtw-rsc", name: "RSC RTW" }),
        ]),
      }));
      expect(dienst.props).toEqual({ art: "geraet", id: "geraet-rsc", name: "RSC Defi", aktiv: true });
      expect(istRekursivJsonSicher(form.props)).toBe(true);
      expect(dynamic).toBe("force-dynamic");

      // IDA-559: wartet auf Bestätigung, oder verweist auf die Akte.
      const beschreibung = (wartung: Parameters<typeof geraetSeitenInhalt>[3]) => (elementeVomTyp(
        geraetSeitenInhalt(testDb.db, "geraet-rsc", new Date("2026-08-07"), wartung), SeitenKopf,
      )[0].props as { beschreibung?: string }).beschreibung;
      expect(beschreibung({ akten: new Map(), offen: new Set(["geraet-rsc"]) })).toBe("Wartung muss noch bestätigen");
      expect(beschreibung({ akten: new Map([["geraet-rsc", "akte-1"]]), offen: new Set() })).toBeUndefined();
    } finally {
      testDb.schliessen();
    }
  });

  it("nimmt für unbekannte IDs den echten notFound-Weg", async () => {
    const { geraetSeitenInhalt } = await import("./page");
    const testDb = migrierteTestDb("lagerbuch-geraet-fehlt-");
    try {
      expect(() => geraetSeitenInhalt(testDb.db, "fehlt", new Date("2026-08-07")))
        .toThrow("NEXT_NOT_FOUND");
      expect(mocks.notFound).toHaveBeenCalledOnce();
    } finally {
      testDb.schliessen();
    }
  });
});
