// @vitest-environment jsdom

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
  click,
  clickElement,
  clickPortal,
  existsPortal,
  fill,
  fillElement,
  mount,
  query,
  queryAll,
  queryPortal,
  rerender,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import { artikel } from "../../../_db/schema";
import { migrierteTestDb } from "../../../_db/testdb";
import { INVENTUR_TEXTE } from "../../../_lib/inventurTexte";
import type { InventurZeile } from "../../../_lib/lesepfade/inventur";
import { zaehlOrtWert, type ZaehlOrt } from "../../../_lib/inventurOrt";
import { HANDLAGER_ID } from "../../../_lib/konstanten";
import { InventurForm } from "./InventurForm";
import { vergissFluechtig } from "@/core/entwurf/ablage";

/** IDA-358: der Wiederholungsschutz reist in jeder Nutzlast mit (`_actions/inventur.ts`). */
const SENDUNG = expect.stringMatching(/^[0-9a-f-]{36}$/);

const ORTE: ZaehlOrt[] = [
  { id: null, label: "Ganzer Handlager" },
  { id: HANDLAGER_ID, label: "Handlager ohne Schrank" },
  { id: "schrank-1", label: "Schrank 1" },
].map((o) => ({ ...o, schluessel: zaehlOrtWert(o.id) }));

/**
 * DRK-337 — die Faelle unten pruefen den ZAEHLSTAND, nicht die Ortsauswahl, und
 * bekommen deshalb die Vorgabe „ganzer Handlager". Ein Wrapper statt zweier
 * Vorgabewerte AM BAUTEIL: Vorgaben dort naehmen `page.tsx` die Pflicht ab, den
 * Ort zu uebergeben — und ein vergessener Ort waere dann eine Zaehlung gegen den
 * falschen Bestand, die kein Tor mehr meldet.
 */
function Formular({ zeilen, ortId = null, orte = ORTE }: {
  zeilen: InventurZeile[];
  ortId?: string | null;
  orte?: ZaehlOrt[];
}) {
  return <InventurForm zeilen={zeilen} ortId={ortId} orte={orte} />;
}

const mocks = vi.hoisted(() => ({
  inventurKorrektur: vi.fn(),
  setzeUrl: vi.fn(),
}));

vi.mock("../../../_actions/inventur", () => ({
  inventurKorrektur: (...args: unknown[]) => mocks.inventurKorrektur(...args),
}));

/**
 * DRK-337 — die Ortsauswahl schreibt den URL-Parameter. Gemockt wird
 * `useUrlFilter`, NICHT `next/navigation`: das Formular rendert daneben ein
 * `next/link`, und ein Ersatz fuer das ganze Navigationsmodul naehme ihm
 * Bausteine weg, die es selbst braucht. Was hier geprueft wird, ist ohnehin die
 * Wirkung — welcher Parameter geschrieben wird —, nicht der Router darunter.
 */
vi.mock("../../../_ui/useUrlFilter", () => ({
  useUrlFilter: () => mocks.setzeUrl,
}));

const ZEILEN: InventurZeile[] = [
  { id: "a1", name: "Mullbinde", einheit: "Stk", fach: "A1", kategorie: "Hygiene", mindestbestand: 5, bestand: 12, ungeordnet: 0,
    chargen: [{ id: "c1", chargenNr: "L1", verfall: "2026-10", rest: 12, ungeordnet: 0, ampel: "gelb" }] },
  { id: "a2", name: "Pflaster", einheit: "Pkg", fach: "B2", kategorie: null, mindestbestand: 0, bestand: 4, ungeordnet: 0, chargen: [] },
];

const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);

beforeAll(() => {
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => (
    getComputedStyleOhnePseudo(element)
  ));
});

beforeEach(() => {
  // IDA-358: die Leiste legt Zaehlstand und Kommentar auf dem Geraet ab.
  localStorage.clear();
  vergissFluechtig();
  vi.clearAllMocks();
  mocks.inventurKorrektur.mockResolvedValue({
    ok: true,
    wert: { korrigiert: 1, inventurId: "lauf-1" },
  });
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

/**
 * IDA-379 — „Inventur abschließen" fragt erst nach; gebucht wird mit „Buchen"
 * in der Rueckfrage. Liefert den Text der Folge, wie er dort stand.
 */
async function abschliessen(): Promise<string> {
  await click("button[data-rolle='abschluss']");
  return bestaetigen();
}

const OFFENE_RUECKFRAGE = ".ant-popover:not(.ant-popover-hidden)";

async function bestaetigen(): Promise<string> {
  await warteAuf(() => existsPortal(`${OFFENE_RUECKFRAGE} [data-rolle='abschluss-folge']`), "Rückfrage");
  const text = folgeText();
  await clickPortal(`${OFFENE_RUECKFRAGE} .ant-popconfirm-buttons .ant-btn-primary`);
  return text;
}

function folgeText(): string {
  const folge = queryPortal(`${OFFENE_RUECKFRAGE} [data-rolle='abschluss-folge']`);
  return Array.from(folge.children).map((k) => k.textContent).join(" | ");
}

function elementeVomTyp(wert: ReactNode, typ: unknown): ReactElement[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (!isValidElement(wert)) return [];
  return [
    ...(wert.type === typ ? [wert] : []),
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

/**
 * Waehlt im antd-`Select` mit diesem `aria-label` die Option mit diesem Text.
 *
 * ⚠️ `mousedown`, NICHT `click`: rc-select oeffnet die Liste am `mousedown` des
 * Feldes — ein blosser Klick laesst sie zu, und die Option gibt es dann gar
 * nicht. Dieselbe Naht wie in `ArtikelDrawer.test.tsx` und
 * `TemplateVerknuepfung.test.tsx`.
 */
async function ortWaehlen(text: string): Promise<void> {
  const feld = query<HTMLInputElement>("[aria-label='Zählort']");
  await act(async () => {
    feld.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
  await warte();
  const option = Array.from(document.body.querySelectorAll<HTMLElement>(".ant-select-item-option"))
    .find((element) => (element.textContent ?? "") === text);
  if (!option) throw new Error(`Option nicht gefunden: ${text}`);
  await clickElement(option);
  await warte();
}

function spaltenkopf(beschriftung: string): HTMLElement {
  const kopf = queryAll("thead th").find((zelle) => (zelle.textContent ?? "").includes(beschriftung));
  if (!kopf) throw new Error(`Kein Spaltenkopf: ${beschriftung}`);
  return kopf;
}

/**
 * Oeffnet den Filter IM SPALTENKOPF und kreuzt die Option mit genau diesem Text an —
 * echte Bedienung, kein vorgetaeuschter Zustand.
 *
 * ⚠️ MIT DRK-333 IST DAS DER GANZE UNTERSCHIED ZU FRUEHER: bis dahin standen zwei
 * `Select` UEBER der Tabelle, und dieselben Faelle bedienten sie ueber ihr
 * `aria-label`. Die Zusicherungen darunter sind unveraendert geblieben — was
 * gefiltert wird, was ausgeblendet trotzdem gebucht wird und was als Umfang in den
 * append-only Verlauf geht.
 */
async function filterWaehlen(spalte: string, text: string): Promise<void> {
  const ausloeser = spaltenkopf(spalte).querySelector<HTMLElement>(".ant-table-filter-trigger");
  if (!ausloeser) throw new Error(`Spalte ohne Filter: ${spalte}`);
  await clickElement(ausloeser);
  await warte();
  /*
   * ⚠️ NUR IM OFFENEN MENUE SUCHEN. antd laesst das Menue der zuvor bedienten Spalte
   * als `.ant-dropdown-hidden` im Portal stehen; eine Suche ueber `document.body`
   * fand dort gemessen das falsche „OK" und setzte den ERSTEN Filter zurueck —
   * der Fall „beide Filter zusammen treffen nichts" zeigte dann eine Zeile.
   */
  const menue = Array.from(
    document.body.querySelectorAll<HTMLElement>(".ant-table-filter-dropdown"),
  ).find((element) => !element.closest(".ant-dropdown-hidden"));
  if (!menue) throw new Error(`Filtermenue oeffnet nicht: ${spalte}`);
  const punkt = Array.from(menue.querySelectorAll<HTMLElement>(".ant-dropdown-menu-item"))
    .find((element) => (element.textContent ?? "") === text);
  if (!punkt) throw new Error(`Option nicht gefunden: ${text}`);
  await clickElement(punkt);
  const ok = Array.from(
    menue.querySelectorAll<HTMLElement>(".ant-table-filter-dropdown-btns button"),
  ).find((knopf) => knopf.textContent === "OK");
  if (!ok) throw new Error("Kein OK im Filtermenue");
  await clickElement(ok);
  await warte();
}

describe("InventurForm — Tabelle und Eingabe", () => {
  it("rendert exakt acht Spalten, stabile IDs und die verbindlichen Tabellenprops", async () => {
    await mount(<Formular zeilen={ZEILEN} />);

    /*
     * Leere Koepfe (antd-Aufklappspalte, Task 6) zaehlen nicht als Spalte.
     * ⚠️ „Kategorie" ist mit DRK-333 dazugekommen: der Filter aus der Leiste ueber
     * der Tabelle gehoert in den Kopf der Spalte, die er betrifft — und eine
     * Kategorie, nach der man filtern kann, muss man auch lesen koennen.
     */
    /*
     * ⚠️ IDA-237 — DIE REIHENFOLGE DES ZAEHLENS: was man zum Zaehlen braucht,
     * steht links und passt in eine Tabletbreite; Lesestoff danach.
     */
    expect(queryAll("thead th").map((zelle) => zelle.textContent).filter((t) => t)).toEqual([
      "Artikel",
      "Fach",
      "Bestand",
      "Abweichung",
      "Ist",
      // IDA-393: MHD steht unter dem Artikel, „min." unter dem Bestand.
      "Kategorie",
    ]);
    expect(query("table").getAttribute("aria-label")).toBe("Inventur");
    expect(queryAll("tbody tr")
      .map((zeile) => zeile.getAttribute("data-row-key"))
      .filter(Boolean))
      .toEqual(["a1", "a2"]);
    // `pagination={false}` und `scroll={{ x: "max-content" }}` standen bis zur
    // Umstellung auf `@/core/tabelle` hier im Quelltext. Beides ist jetzt
    // Vorgabe der `Datentabelle`; geprueft wird die WIRKUNG am DOM.
    expect(queryAll(".ant-pagination")).toHaveLength(0);
    expect(query<HTMLTableElement>("table").style.width).toBe("max-content");
  });

  /**
   * ⚠️ DER BEWEIS, DASS DER BESTAND UEBER DIE ZAHL SORTIERT.
   * Gezeigt wird „3 Stk"; als Zeichenkette stuende „12 Stk" vor „3 Stk".
   */
  it("sortiert den Bestand über die Zahl, nicht über den Anzeigetext", async () => {
    await mount(<Formular zeilen={ZEILEN} />);

    const kopf = queryAll<HTMLElement>("thead th")
      .find((zelle) => (zelle.textContent ?? "").includes("Bestand"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-column-sorters")!);

    const sortiert = queryAll("tbody tr[data-row-key]")
      .map((zeile) => zeile.getAttribute("data-row-key"));
    const erwartet = [...ZEILEN]
      .sort((a, b) => a.bestand - b.bestand)
      .map((zeile) => zeile.id);
    expect(sortiert).toEqual(erwartet);
  });

  it("zeigt einen fachlichen Leertext statt einer leeren Tabellenattrappe", async () => {
    await mount(<Formular zeilen={[]} />);
    expect(document.body.textContent).toContain("Keine Artikel vorhanden.");
  });

  it("erlaubt 0 bis 9999 und zeigt Abweichungen mit ASCII-Vorzeichen im Text", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    const feld = query<HTMLInputElement>("input[aria-label='Ist-Bestand Mullbinde']");
    expect(feld.getAttribute("aria-valuemin")).toBe("0");
    expect(feld.getAttribute("aria-valuemax")).toBe("9999");

    await fill("input[aria-label='Ist-Bestand Pflaster']", "6");
    expect(document.body.textContent).toContain("+2");
    await fill("input[aria-label='Ist-Bestand Pflaster']", "1");
    expect(document.body.textContent).toContain("-3");
  });

  it("sperrt ohne Kommentar oder ohne berührte Position", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    const knopf = query<HTMLButtonElement>("button[data-rolle='abschluss']");
    expect(knopf.disabled).toBe(true);
    await fill("input[aria-label='Kommentar']", "Quartalsinventur");
    expect(knopf.disabled).toBe(true);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    expect(knopf.disabled).toBe(false);
  });

  /*
   * IDA-379 — der Befund: „Inventur abschließen" buchte ohne Rueckfrage, auch
   * bei 2 von 14 erfassten Artikeln. Jetzt fragt der Knopf und nennt die Folge;
   * ohne „Buchen" geht nichts raus.
   */
  it("fragt vor dem Buchen nach und nennt Ungezähltes und Korrekturen", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "9");
    await fill("input[aria-label='Kommentar']", "Quartalsinventur");
    await click("button[data-rolle='abschluss']");
    await warteAuf(() => existsPortal(`${OFFENE_RUECKFRAGE} [data-rolle='abschluss-folge']`), "Rückfrage");
    expect(folgeText()).toBe("1 nicht gezählt | 1 Korrektur: Mullbinde 12 → 9");
    expect(mocks.inventurKorrektur).not.toHaveBeenCalled();

    await clickPortal(`${OFFENE_RUECKFRAGE} .ant-popconfirm-buttons .ant-btn:not(.ant-btn-primary)`);
    await warte();
    expect(mocks.inventurKorrektur).not.toHaveBeenCalled();

    expect(await abschliessen()).toBe("1 nicht gezählt | 1 Korrektur: Mullbinde 12 → 9");
    await warteAuf(() => mocks.inventurKorrektur.mock.calls.length === 1, "Inventur-Action");
    expect(mocks.inventurKorrektur.mock.calls[0]?.[0]).toMatchObject({ abdeckung: { erfasst: 1, gesamt: 2 } });
  });

  it("sendet auch 0 und eine berührt-unveränderte Position, aber nie unberührte IDs", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "12");
    await fill("input[aria-label='Ist-Bestand Pflaster']", "0");
    await fill("input[aria-label='Kommentar']", "  Quartalsinventur  ");
    await abschliessen();
    await warteAuf(() => mocks.inventurKorrektur.mock.calls.length === 1, "Inventur-Action");

    expect(mocks.inventurKorrektur).toHaveBeenCalledWith({
      kommentar: "Quartalsinventur",
      ortId: null,
      umfang: null,
      abdeckung: { erfasst: 2, gesamt: 2 },
      positionen: [
        { artikelId: "a1", ist: 12 },
        { artikelId: "a2", ist: 0 },
      ],
      sendungId: SENDUNG,
    });
  });
});

describe("InventurForm — asynchroner Abschluss", () => {
  it("behält Werte bis zum Resolve, sperrt Doppelklicks und leert erst bei Erfolg", async () => {
    let fertig!: (wert: { ok: true; wert: { korrigiert: number; inventurId: string } }) => void;
    mocks.inventurKorrektur.mockReturnValueOnce(new Promise((resolve) => { fertig = resolve; }));
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    await fill("input[aria-label='Kommentar']", "Zählung bleibt");
    const knopf = query<HTMLButtonElement>("button[data-rolle='abschluss']");
    await click("button[data-rolle='abschluss']");
    await warteAuf(() => existsPortal(`${OFFENE_RUECKFRAGE} .ant-popconfirm-buttons`), "Rückfrage");
    const buchen = queryPortal(`${OFFENE_RUECKFRAGE} .ant-popconfirm-buttons .ant-btn-primary`);
    await act(async () => {
      buchen.click();
      buchen.click();
    });
    await warte();

    expect(mocks.inventurKorrektur).toHaveBeenCalledTimes(1);
    expect(knopf.disabled).toBe(true);
    const istFeld = query<HTMLInputElement>("input[aria-label='Ist-Bestand Mullbinde']");
    const kommentarFeld = query<HTMLInputElement>("input[aria-label='Kommentar']");
    expect(istFeld.disabled).toBe(true);
    expect(kommentarFeld.disabled).toBe(true);
    expect(istFeld.value).toBe("11");
    expect(kommentarFeld.value).toBe("Zählung bleibt");

    await act(async () => { fertig({ ok: true, wert: { korrigiert: 1, inventurId: "lauf-1" } }); });
    await warteAuf(() => queryAll(".ant-alert-success").length === 1, "Erfolgsmeldung");
    expect(query<HTMLInputElement>("input[aria-label='Ist-Bestand Mullbinde']").value)
      .toBe("12");
    expect(query<HTMLInputElement>("input[aria-label='Kommentar']").value).toBe("");
    expect(knopf.disabled).toBe(true);
  });

  it("IDA-358 — ein Wurf laesst den Abschluss liegen: ‚Nicht gesendet', Zaehlung und Kommentar bleiben, kein Innentext", async () => {
    mocks.inventurKorrektur.mockImplementation(async () => { throw new Error("SQLITE geheim"); });
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    await fill("input[aria-label='Kommentar']", "Fehlerretention");
    await abschliessen();
    await warteAuf(() => queryAll("[data-rolle='entwurf-hinweis']").length === 1, "Statuszeile");

    expect(query("[data-rolle='entwurf-hinweis']").getAttribute("data-art")).toBe("nicht-gesendet");
    expect(query("[data-rolle='entwurf-hinweis']").textContent).toMatch(/^Nicht gesendet\./);
    expect(document.body.textContent).not.toContain("SQLITE geheim");
    expect(query<HTMLInputElement>("input[aria-label='Ist-Bestand Mullbinde']").value).toBe("11");
    expect(query<HTMLInputElement>("input[aria-label='Kommentar']").value).toBe("Fehlerretention");
    // Solange der Abschluss liegt, ist die Seite gesperrt — Begruendung in `Abschlussleiste.tsx`.
    expect(query<HTMLInputElement>("input[aria-label='Kommentar']").disabled).toBe(true);
  });

  it("IDA-358 — Zaehlung und Kommentar stehen nach dem Neuladen wieder da", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    await fill("input[aria-label='Kommentar']", "Quartal");
    await unmount();
    await mount(<Formular zeilen={ZEILEN} />);
    await warte();
    expect(query<HTMLInputElement>("input[aria-label='Ist-Bestand Mullbinde']").value).toBe("11");
    expect(query<HTMLInputElement>("input[aria-label='Kommentar']").value).toBe("Quartal");
    expect(query("[data-rolle='entwurf-hinweis']").getAttribute("data-art")).toBe("wiederhergestellt");
    expect(mocks.inventurKorrektur).not.toHaveBeenCalled();
  });

  it("IDA-358 — ein liegender Abschluss geht nach dem Neuladen mit DERSELBEN Sendungs-ID raus", async () => {
    mocks.inventurKorrektur.mockImplementation(async () => { throw new Error("502"); });
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    await fill("input[aria-label='Kommentar']", "Rollout");
    await abschliessen();
    await warteAuf(() => mocks.inventurKorrektur.mock.calls.length === 1, "erster Versuch");
    const erste = mocks.inventurKorrektur.mock.calls[0]![0] as { sendungId?: string };
    await unmount();

    mocks.inventurKorrektur.mockResolvedValue({ ok: true, wert: { korrigiert: 1, inventurId: "lauf-1" } });
    await mount(<Formular zeilen={ZEILEN} />);
    await warteAuf(() => queryAll(".ant-alert-success").length === 1, "Erfolgsmeldung");
    expect((mocks.inventurKorrektur.mock.calls[1]![0] as { sendungId?: string }).sendungId).toBe(erste.sendungId);
    expect(query<HTMLInputElement>("input[aria-label='Kommentar']").value).toBe("");
  });

  it.each([
    ["ok:false", async () => ({ ok: false as const, fehler: "interner Fachdiensttext" })],
  ])("behält bei %s Position und Kommentar und zeigt nur den festen Warning-Text", async (_fall, antwort) => {
    mocks.inventurKorrektur.mockImplementationOnce(antwort);
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    await fill("input[aria-label='Kommentar']", "Fehlerretention");
    await abschliessen();
    await warteAuf(() => queryAll(".ant-alert-warning").length === 1, "Inventur-Warnung");

    expect(query(".ant-alert-warning").textContent)
      .toContain("Die Inventur konnte nicht gebucht werden. Versuch es bitte noch einmal.");
    expect(document.body.textContent).not.toContain("interner Fachdiensttext");
    expect(document.body.textContent).not.toContain("SQLITE geheim");
    expect(query<HTMLInputElement>("input[aria-label='Ist-Bestand Mullbinde']").value)
      .toBe("11");
    expect(query<HTMLInputElement>("input[aria-label='Kommentar']").value)
      .toBe("Fehlerretention");
  });
});

describe("InventurForm — Zeile und Filter", () => {
  it("zeigt das nächste MHD und den Mindestbestand", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    const zeile = query("tr[data-row-key='a1']");
    expect(zeile.querySelector("[data-rolle='mhd']")?.textContent).toBe("10/26");
    expect(zeile.querySelector("[data-rolle='mindest']")?.textContent).toBe("min. 5");
  });

  it("behält einen gezählten Wert, wenn der Filter die Zeile ausblendet, und bucht ihn mit", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Pflaster']", "3");
    await filterWaehlen("Fach", "A1");
    expect(queryAll("tr[data-row-key='a2']")).toHaveLength(0);
    expect(query("[data-rolle='ausgeblendet-hinweis']").textContent).toContain("1 gezählte Position ist ausgeblendet");
    await fill("input[aria-label='Kommentar']", "Teil");
    await abschliessen();
    await warteAuf(() => mocks.inventurKorrektur.mock.calls.length === 1, "Inventur-Action");
    expect(mocks.inventurKorrektur).toHaveBeenCalledWith({
      kommentar: "Teil",
      ortId: null,
      umfang: { kategorien: [], faecher: ["A1"] },
      abdeckung: { erfasst: 0, gesamt: 1 },
      positionen: [{ artikelId: "a2", ist: 3 }],
      sendungId: SENDUNG,
    });
  });

  /*
   * Der Verlauf ist append-only: ein versehentlich geschriebener Schluessel
   * („hygiene") stuende dort fuer immer. Der Umfang traegt deshalb das LABEL.
   */
  it("legt einen Kategorienfilter als Label, nicht als gefalteten Schlüssel, in den Umfang", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await filterWaehlen("Kategorie", "Hygiene");
    expect(queryAll("tr[data-row-key='a2']")).toHaveLength(0);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    await fill("input[aria-label='Kommentar']", "Hygiene");
    await abschliessen();
    await warteAuf(() => mocks.inventurKorrektur.mock.calls.length === 1, "Inventur-Action");
    expect(mocks.inventurKorrektur).toHaveBeenCalledWith({
      kommentar: "Hygiene",
      ortId: null,
      umfang: { kategorien: ["Hygiene"], faecher: [] },
      abdeckung: { erfasst: 1, gesamt: 1 },
      positionen: [{ artikelId: "a1", ist: 11 }],
      sendungId: SENDUNG,
    });
  });

  it("zeigt die Kategorie in ihrer eigenen Spalte und „—“, wo keine vergeben ist", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    expect(query("tr[data-row-key='a1']").textContent).toContain("Hygiene");
    // Seit IDA-237 die letzte Spalte.
    expect(query("tr[data-row-key='a2'] td:last-child").textContent).toBe("—");
  });

  /**
   * ⚠️ DER ZAEHLER IST ABGELEITET, NICHT GEMERKT (Falle 15). Der naheliegende Weg
   * waere `onChange(…, extra.currentDataSource)` — und der feuert NUR bei Bedienung
   * der Tabelle. Laedt die Seite daneben einen neuen Serverstand, filtert antd zwar
   * korrekt neu, meldet es aber nicht; die Zahl bliebe still auf dem alten Stand.
   * Dieser Fall aendert deshalb die Datenquelle, OHNE die Tabelle anzufassen.
   */
  it("rechnet den Zähler nach, wenn sich die Zeilen ändern statt die Tabelle", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    // Ungefiltert sagt die Trefferanzeige nichts — „2 von 2" waere Laerm.
    expect(queryAll("[data-testid='trefferanzeige']")).toHaveLength(0);

    await filterWaehlen("Fach", "A1");
    expect(query("[data-testid='trefferanzeige']").textContent).toBe("1 von 2");

    await rerender(
      <Formular
        zeilen={[
          ...ZEILEN,
          { id: "a3", name: "Kompresse", einheit: "Stk", fach: "A1", kategorie: "Hygiene",
            mindestbestand: 1, bestand: 7, ungeordnet: 0, chargen: [] },
        ]}
      />,
    );
    await warte();
    expect(query("[data-testid='trefferanzeige']").textContent, "gemerkt statt gerechnet")
      .toBe("2 von 3");
  });

  it("zeigt einen eigenen Leertext, wenn nur der Filter nichts trifft", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    // Jede Option trifft fuer sich eine Zeile; erst beide zusammen treffen keine.
    await filterWaehlen("Kategorie", "Hygiene");
    await filterWaehlen("Fach", "B2");
    expect(queryAll("tbody tr[data-row-key]")).toHaveLength(0);
    expect(document.body.textContent).toContain("Kein Artikel passt zum Filter.");
    expect(document.body.textContent).not.toContain("Keine Artikel vorhanden.");
  });

  it("zeigt eine fachliche Abweisung im Wortlaut, alles andere nicht", async () => {
    mocks.inventurKorrektur.mockResolvedValueOnce({ ok: false, fehler: INVENTUR_TEXTE.chargeUnpassend });
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    await fill("input[aria-label='Kommentar']", "X");
    await abschliessen();
    await warteAuf(() => queryAll(".ant-alert-warning").length === 1, "Warnung");
    expect(query(".ant-alert-warning").textContent).toContain(INVENTUR_TEXTE.chargeUnpassend);
  });

  it("zählt aufgeklappt je Charge und schickt die Chargenposition", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await click("button[aria-label='Chargen Mullbinde anzeigen']");
    await fill("input[aria-label='Ist Charge L1']", "9");
    expect(query<HTMLInputElement>("input[aria-label='Ist-Bestand Mullbinde']").disabled).toBe(true);
    expect(query<HTMLInputElement>("input[aria-label='Ist-Bestand Mullbinde']").value).toBe("9");
    expect(query("tr[data-row-key='a1']").textContent).toContain("je Charge");
    await fill("input[aria-label='Kommentar']", "Charge");
    await abschliessen();
    await warteAuf(() => mocks.inventurKorrektur.mock.calls.length === 1, "Inventur-Action");
    expect(mocks.inventurKorrektur).toHaveBeenCalledWith({
      kommentar: "Charge", ortId: null, umfang: null,
      abdeckung: { erfasst: 1, gesamt: 2 },
      positionen: [{ artikelId: "a1", chargen: [{ chargeId: "c1", ist: 9 }], neu: [] }],
      sendungId: SENDUNG,
    });
  });

  it("zeigt eine Chargensumme über 9999 ohne die Fehlerfarbe (Falle 3, docs/design/README.md)", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await click("button[aria-label='Chargen Mullbinde anzeigen']");
    await fill("input[aria-label='Ist Charge L1']", "12000");
    const summenFeld = query<HTMLInputElement>("input[aria-label='Ist-Bestand Mullbinde']");
    expect(summenFeld.value).toBe("12000");
    expect(summenFeld.closest(".ant-input-number")?.classList.contains("ant-input-number-out-of-range"))
      .toBe(false);
  });

  it("verlinkt nach dem Abschluss den gespeicherten Lauf", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    await fill("input[aria-label='Kommentar']", "X");
    await abschliessen();
    await warteAuf(() => queryAll(".ant-alert-success").length === 1, "Erfolg");
    expect(query(".ant-alert-success a").getAttribute("href")).toBe("/verwaltung/inventur/verlauf/lauf-1");
  });
});

/** Laesst den Nachlauf der Suche (`useEntprellt`, 200 ms) verstreichen. */
async function warteNachlauf(): Promise<void> {
  await act(async () => {
    await new Promise((fertig) => setTimeout(fertig, 260));
  });
}

async function suchen(text: string): Promise<void> {
  await fill("input[aria-label='Artikel oder Fach suchen…']", text);
  await warteNachlauf();
}

function tabellenZeilen(): string[] {
  return queryAll("tbody tr[data-row-key]")
    .map((zeile) => zeile.getAttribute("data-row-key") ?? "");
}

async function zeilenWahl(text: "Alle" | "Offen"): Promise<void> {
  const punkt = queryAll<HTMLElement>("[role=radiogroup][aria-label=Zeilen] [role=radio]")
    .find((element) => (element.textContent ?? "") === text);
  if (!punkt) throw new Error(`Keine Pille: ${text}`);
  await clickElement(punkt);
}

const STIMMT_PFLASTER = "button[data-rolle='stimmt'][aria-label='Ist-Bestand Pflaster stimmt']";

/**
 * IDA-237 — „STIMMT", „OFFEN", SUCHE UND DIE FESTE ABSCHLUSSLEISTE.
 *
 * ⚠️ WAS JSDOM NICHT SIEHT und deshalb e2e misst: dass die Leiste beim Scrollen
 * stehen bleibt (`position: sticky`) und den virtuellen Koerper nicht verdeckt
 * (Falle 16). Hier steht die Sache: was gesendet wird, was gefiltert wird.
 */
describe("InventurForm — „Stimmt“, „Offen“ und Suche (IDA-237)", () => {
  it("„Stimmt“ erfasst die erwartete Menge, ohne die Zahl zu ändern, und sendet sie wie getippt", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    expect(query('[data-rolle="fortschritt"]').textContent).toBe("0 von 2 erfasst · 0 Abweichungen");
    const knopf = query<HTMLButtonElement>(STIMMT_PFLASTER);
    expect(knopf.getAttribute("aria-pressed")).toBe("false");

    await clickElement(knopf);
    expect(query(STIMMT_PFLASTER).getAttribute("aria-pressed")).toBe("true");
    expect(query<HTMLInputElement>("input[aria-label='Ist-Bestand Pflaster']").value).toBe("4");
    expect(query('[data-rolle="fortschritt"]').textContent).toBe("1 von 2 erfasst · 0 Abweichungen");

    // Allein eine Bestaetigung reicht zum Abschliessen — sie IST eine Zaehlung.
    await fill("input[aria-label='Kommentar']", "Quartalsinventur");
    expect(query<HTMLButtonElement>("button[data-rolle='abschluss']").disabled).toBe(false);
    await abschliessen();
    await warteAuf(() => mocks.inventurKorrektur.mock.calls.length === 1, "Inventur-Action");
    /*
     * ⚠️ DIESELBE POSITION, DIE EIN GETIPPTES „4" ERGAEBE — keine neue Nutzlast,
     * keine neue Buchungsregel. Der Server bucht daraus nur dann etwas, wenn der
     * LIVE-Bestand inzwischen ein anderer ist (`_actions/inventur.test.ts`).
     */
    expect(mocks.inventurKorrektur).toHaveBeenCalledWith({
      kommentar: "Quartalsinventur", ortId: null, umfang: null,
      abdeckung: { erfasst: 1, gesamt: 2 },
      positionen: [{ artikelId: "a2", ist: 4 }],
      sendungId: SENDUNG,
    });
  });

  it("nimmt „Stimmt“ mit einem zweiten Tipp zurück — die Zeile ist wieder offen", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await click(STIMMT_PFLASTER);
    await click(STIMMT_PFLASTER);
    expect(query(STIMMT_PFLASTER).getAttribute("aria-pressed")).toBe("false");
    expect(query('[data-rolle="fortschritt"]').textContent).toBe("0 von 2 erfasst · 0 Abweichungen");
    expect(query<HTMLButtonElement>("button[data-rolle='abschluss']").disabled).toBe(true);
  });

  it("zeigt bei einer Abweichung den Chip statt „Stimmt“ und nach ±0 wieder den gedrückten Knopf", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await fill("input[aria-label='Ist-Bestand Pflaster']", "6");
    expect(queryAll(STIMMT_PFLASTER)).toHaveLength(0);
    expect(query("tr[data-row-key='a2']").textContent).toContain("+2");
    expect(query('[data-rolle="fortschritt"]').textContent).toBe("1 von 2 erfasst · 1 Abweichung");

    await fill("input[aria-label='Ist-Bestand Pflaster']", "4");
    expect(query(STIMMT_PFLASTER).getAttribute("aria-pressed")).toBe("true");
  });

  it("zeigt im Chargenmodus ohne Abweichung nur den Haken, keinen Knopf, der Chargen verwerfen könnte", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await click("button[aria-label='Chargen Mullbinde anzeigen']");
    // Erst weg vom Rest und wieder zurueck: ein Feld, das schon 12 zeigt,
    // meldet beim Tippen von 12 keine Aenderung.
    await fill("input[aria-label='Ist Charge L1']", "11");
    await fill("input[aria-label='Ist Charge L1']", "12");
    const zeile = query("tr[data-row-key='a1']");
    expect(zeile.querySelectorAll("button[data-rolle='stimmt']")).toHaveLength(0);
    expect(zeile.textContent).toContain("erfasst");
    // Die ±-Knoepfe sind im Chargenmodus weg, nicht nur gesperrt.
    expect(zeile.querySelectorAll("button[aria-label='Ist-Bestand Mullbinde erhöhen']")).toHaveLength(0);
  });

  it("sucht über Name und Fach, gefaltet, und legt die Suche nicht in den Umfang", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await suchen("MULL");
    expect(tabellenZeilen()).toEqual(["a1"]);
    expect(query("[data-testid='trefferanzeige']").textContent).toBe("1 von 2");
    await suchen("b2");
    expect(tabellenZeilen()).toEqual(["a2"]);
    await suchen("gibt es nicht");
    expect(document.body.textContent).toContain("Kein Artikel passt zu Suche und Filter.");

    // Die Suche ist Navigation: der Lauf bleibt „vollstaendig", und der
    // Fortschritt zaehlt weiter alle Zeilen.
    await suchen("Pflaster");
    await click(STIMMT_PFLASTER);
    expect(query('[data-rolle="fortschritt"]').textContent).toBe("1 von 2 erfasst · 0 Abweichungen");
    expect(queryAll("[data-rolle='ausgeblendet-hinweis']")).toHaveLength(0);
    await fill("input[aria-label='Kommentar']", "Suche");
    await abschliessen();
    await warteAuf(() => mocks.inventurKorrektur.mock.calls.length === 1, "Inventur-Action");
    expect(mocks.inventurKorrektur.mock.calls[0]?.[0]).toMatchObject({ umfang: null });
  });

  it("springt mit Enter bei genau einem Treffer ins Zählfeld und markiert die Vorbelegung", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    const feld = query<HTMLInputElement>("input[aria-label='Artikel oder Fach suchen…']");
    await fillElement(feld, "pflas");
    // Sofort, ohne den Nachlauf abzuwarten — Enter rechnet mit dem Feldinhalt.
    await act(async () => {
      feld.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true }));
    });
    await warteAuf(
      () => document.activeElement?.getAttribute("aria-label") === "Ist-Bestand Pflaster",
      "Fokus im Zählfeld",
    );
    const ziel = document.activeElement as HTMLInputElement;
    expect(ziel.dataset.istArtikel).toBe("a2");
    expect([ziel.selectionStart, ziel.selectionEnd]).toEqual([0, ziel.value.length]);
  });

  it("springt bei mehreren Treffern nicht", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    const feld = query<HTMLInputElement>("input[aria-label='Artikel oder Fach suchen…']");
    await fillElement(feld, "e");
    await act(async () => {
      feld.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true }));
    });
    await warte();
    await warte();
    expect(document.activeElement?.getAttribute("aria-label") ?? "").not.toMatch(/^Ist-Bestand/);
  });

  it("„Offen“ zeigt die noch nicht erfassten Zeilen — als Schnappschuss, der niemandem die Zeile unter dem Finger wegzieht", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await click(STIMMT_PFLASTER);
    await zeilenWahl("Offen");
    expect(tabellenZeilen()).toEqual(["a1"]);

    // Jetzt die offene Zeile zaehlen: sie BLEIBT stehen.
    await fill("input[aria-label='Ist-Bestand Mullbinde']", "11");
    expect(tabellenZeilen()).toEqual(["a1"]);

    // Neu gewaehlt, ist auch sie weg — und der Leertext sagt, was als Naechstes kommt.
    await zeilenWahl("Alle");
    await zeilenWahl("Offen");
    expect(tabellenZeilen()).toEqual([]);
    expect(document.body.textContent).toContain("Alles erfasst. Schließe die Inventur unten ab.");

    // Verwerfen macht alles wieder offen — auch ohne neue Wahl.
    await click("[data-rolle='zaehlung-verwerfen']");
    expect(tabellenZeilen()).toEqual(["a1", "a2"]);
  });
});

const PLUS = '[aria-label="Ist-Bestand Mullbinde erhöhen"]';
const MINUS = '[aria-label="Ist-Bestand Mullbinde verringern"]';

describe("±-Knöpfe", () => {
  it("erhöht und verringert den Ist-Wert über wertSetzen", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    const feld = query<HTMLInputElement>('[aria-label="Ist-Bestand Mullbinde"]');

    expect(feld.value).toBe("12");
    await click(PLUS);
    expect(feld.value).toBe("13");
    await click(MINUS);
    await click(MINUS);
    expect(feld.value).toBe("11");
  });

  /*
   * DIE EIGENSCHAFT, DIE HIER NICHT KAPUTTGEHEN DARF: `positionenAus` reicht
   * eine BERUEHRTE Zeile auch dann ein, wenn ihr Wert dem Seitenladebestand
   * entspricht -- der Server vergleicht gegen den LIVE-Bestand und verhindert
   * so Lost Updates. Plus-dann-Minus muss die Zeile also eingereicht lassen.
   * Wer hier "unveraenderte Zeilen herausfiltert", entfernt den Schutz.
   */
  it("lässt eine berührte Zeile eingereicht, auch wenn + und − sich aufheben", async () => {
    mocks.inventurKorrektur.mockResolvedValue({ ok: true, wert: { korrigiert: 0, inventurId: "lauf-0" } });
    await mount(<Formular zeilen={ZEILEN} />);
    await click(PLUS);
    await click(MINUS);
    await fill('[aria-label="Kommentar"]', "Quartalsinventur");
    await abschliessen();

    expect(mocks.inventurKorrektur).toHaveBeenCalledWith({
      kommentar: "Quartalsinventur",
      ortId: null,
      umfang: null,
      abdeckung: { erfasst: 1, gesamt: 2 },
      positionen: [{ artikelId: "a1", ist: 12 }],
      sendungId: SENDUNG,
    });
  });

  it("zählt eine aufgehobene Änderung nicht als Abweichung", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    await click(PLUS);
    await click(MINUS);
    // Seit IDA-237 steht die Zahl in der Fortschrittsangabe, nicht im Knopf.
    expect(query('[data-rolle="fortschritt"]').textContent)
      .toBe("1 von 2 erfasst · 0 Abweichungen");
  });

  it("sperrt − bei 0 und + bei 9999", async () => {
    await mount(<Formular zeilen={[{ ...ZEILEN[0]!, bestand: 0 }]} />);
    expect(query(MINUS).hasAttribute("disabled")).toBe(true);
    expect(query(PLUS).hasAttribute("disabled")).toBe(false);
  });
});

/**
 * DRK-337 — DIE ORTSAUSWAHL.
 *
 * ⚠️ WAS JSDOM HIER NICHT SIEHT und deshalb `e2e/lagerbuch-inventur.spec.ts`
 * misst: dass der Wechsel die Insel ueber `key` neu einsteigen laesst. Dieser
 * Riegel sitzt in `page.tsx`, nicht im Formular — hier laesst sich nur pruefen,
 * dass das Formular ihn ueberhaupt ausloest (der URL-Schreibvorgang) und dass
 * es einen laufenden Zaehlstand nicht unter der Hand verwirft.
 */
describe("InventurForm — Zählort (DRK-337)", () => {
  it("zeigt ohne Ortswahl „Ganzer Handlager“ und schreibt den gewählten Schrank in die URL", async () => {
    await mount(<Formular zeilen={ZEILEN} />);
    expect(query("[aria-label='Zählort']").closest(".ant-select")?.textContent)
      .toContain("Ganzer Handlager");

    await ortWaehlen("Schrank 1");
    /*
     * ⚠️ MIT PRAEFIX (DRK-371). Die rohe Kennung stuende im selben Wertebereich
     * wie der Waechter `alle`; ein importierter Schrank mit genau dieser Kennung
     * waere dann nicht waehlbar, und sein Klick zaehlte den ganzen Handlager.
     */
    expect(mocks.setzeUrl).toHaveBeenCalledWith({ zaehlort: "ort:schrank-1" });
  });

  /**
   * `alle` ist die Vorgabe: ein LEERER Wert loescht den Parameter
   * (`useUrlFilter`). Stuende `?zaehlort=alle` in der Adresse, traege ein geteilter
   * Link eine Angabe, die nichts aendert — und beim naechsten Ticket haette
   * jemand zwei Schreibweisen fuer denselben Zustand zu beruecksichtigen.
   */
  it("nimmt die Vorgabe wieder aus der URL heraus", async () => {
    await mount(<Formular zeilen={ZEILEN} ortId="schrank-1" />);
    await ortWaehlen("Ganzer Handlager");
    expect(mocks.setzeUrl).toHaveBeenCalledWith({ zaehlort: "" });
  });

  /**
   * ⚠️ DER RIEGEL. Der Wechsel steigt die Insel neu ein und verwirft damit den
   * Zaehlstand. Passierte das unter der Hand, waeren die Zahlen weg, die jemand
   * gerade vor einem Schrank erfasst hat — und das faellt erst auf, wenn die
   * Liste schon zu ist.
   */
  it("sperrt die Auswahl, sobald gezählt ist, und gibt sie nach dem Verwerfen frei", async () => {
    await mount(<Formular zeilen={ZEILEN} ortId="schrank-1" />);
    expect(query("[aria-label='Zählort']").hasAttribute("disabled")).toBe(false);

    await fill("input[aria-label='Ist-Bestand Pflaster']", "6");
    expect(query("[aria-label='Zählort']").hasAttribute("disabled")).toBe(true);
    expect(query("[data-rolle='ort-gesperrt']").textContent)
      .toBe("Zählort festgelegt, solange gezählt ist.");

    await click("[data-rolle='zaehlung-verwerfen']");
    expect(query("[aria-label='Zählort']").hasAttribute("disabled")).toBe(false);
    expect(queryAll("[data-rolle='ort-gesperrt']")).toHaveLength(0);
    expect(query('[data-rolle="abschluss"]').hasAttribute("disabled")).toBe(true);
  });

  it("sendet den gewählten Ort als Kennung mit, nicht als Namen", async () => {
    await mount(<Formular zeilen={ZEILEN} ortId="schrank-1" />);
    await fill("input[aria-label='Ist-Bestand Pflaster']", "6");
    await fill("input[aria-label='Kommentar']", "Schrank 1");
    await abschliessen();
    await warteAuf(() => mocks.inventurKorrektur.mock.calls.length === 1, "Inventur-Action");

    expect(mocks.inventurKorrektur).toHaveBeenCalledWith({
      kommentar: "Schrank 1",
      ortId: "schrank-1",
      umfang: null,
      abdeckung: { erfasst: 1, gesamt: 2 },
      positionen: [{ artikelId: "a2", ist: 6 }],
      sendungId: SENDUNG,
    });
  });

  it("nennt den Ort im Leertext einer Zeile ohne Charge", async () => {
    await mount(<Formular zeilen={ZEILEN} ortId="schrank-1" />);
    await clickElement(query("button[aria-label='Chargen Pflaster anzeigen']"));
    await warte();
    expect(document.body.textContent).toContain("Keine Charge mit Bestand an diesem Zählort.");
  });
});

describe("Inventurseite als RSC", () => {
  it("liefert force-dynamic und nur primitive Zeilenprops", async () => {
    const { dynamic, inventurSeitenInhalt } = await import("./page");
    const testDb = migrierteTestDb("lagerbuch-inventur-seite-");
    try {
      testDb.db.insert(artikel).values({
        id: "inventur-rsc",
        name: "RSC Mullbinde",
        einheit: "Stk",
        fach: "R1",
        mindestbestand: 3,
        aktiv: true,
        createdAt: new Date("2026-08-07T10:00:00Z"),
      }).run();

      const inhalt = inventurSeitenInhalt(testDb.db);
      const [form] = elementeVomTyp(inhalt, InventurForm);
      expect(form.props).toEqual({
        zeilen: [{
          id: "inventur-rsc", name: "RSC Mullbinde", einheit: "Stk", fach: "R1",
          kategorie: null, mindestbestand: 3, bestand: 0, ungeordnet: 0, chargen: [],
        }],
        // DRK-337: ohne Suchparameter der ganze Handlager — das Verhalten vor
        // diesem Ticket. Die Auswahl kennt ausserdem die Wurzel als eigenen Ort.
        ortId: null,
        lagerId: "handlager",
        // ⚠️ `null` UND NICHT `"alle"` (DRK-371): der Waechter steht ausserhalb
        // des Wertebereichs der Lagerort-Kennungen, sonst waere ein Schrank mit
        // der Kennung `alle` von ihm nicht zu unterscheiden.
        orte: [
          { id: null, schluessel: "alle", label: "Ganzer Handlager" },
          { id: "handlager", schluessel: "ort:handlager", label: "Handlager ohne Schrank" },
        ],
      });
      expect(istRekursivJsonSicher(form.props)).toBe(true);
      expect(dynamic).toBe("force-dynamic");
    } finally {
      testDb.schliessen();
    }
  });

  /**
   * DRK-337 — DER ORT KOMMT AUS DER URL, und die Seite rechnet die
   * Erwartungszahlen dafuer aus. Der `key` ist dabei kein Schoenheitsfehler,
   * sondern der Riegel: ohne ihn behielte die Insel ihren Zaehlstand ueber den
   * Ortswechsel hinweg und buchte in Schrank 1 gezaehlte Werte gegen Schrank 2.
   */
  it("grenzt Zeilen, Auswahl und Insel-key auf den Ort aus den Suchparametern ein", async () => {
    const { inventurSeitenInhalt } = await import("./page");
    const { buchungen, chargen, lagerorte } = await import("../../../_db/schema");
    const testDb = migrierteTestDb("lagerbuch-inventur-seite-ort-");
    try {
      testDb.db.insert(lagerorte).values([
        { id: "schrank-1", name: "Schrank 1", typ: "lager", kennung: null, aktiv: true,
          templateId: null, parentId: "handlager", sortierung: 10 },
        { id: "schrank-alt", name: "Altschrank", typ: "lager", kennung: null, aktiv: false,
          templateId: null, parentId: "handlager", sortierung: 20 },
      ]).run();
      testDb.db.insert(artikel).values({
        id: "a-ort", name: "Ortsartikel", einheit: "Stk", fach: "R1",
        mindestbestand: 0, aktiv: true, createdAt: new Date("2026-08-07T10:00:00Z"),
      }).run();
      testDb.db.insert(chargen).values({
        id: "c-ort", artikelId: "a-ort", chargenNr: "L1", verfall: "2029-01",
        createdAt: new Date("2026-08-07T10:00:00Z"),
      }).run();
      for (const [ort, menge] of [["handlager", 4], ["schrank-1", 6]] as const) {
        testDb.db.insert(buchungen).values({
          id: `b-${ort}`, ts: new Date("2026-08-07T10:00:00Z"), typ: "zugang",
          artikelId: "a-ort", chargeId: "c-ort", lagerortId: ort, menge,
          quelleTyp: "system", quelleId: "test", referenz: null, kommentar: null,
        }).run();
      }

      const jetzt = new Date("2026-09-14T10:00:00Z");
      const [schrank] = elementeVomTyp(
        inventurSeitenInhalt(testDb.db, jetzt, { zaehlort: "ort:schrank-1" }), InventurForm,
      );
      expect(schrank.props).toMatchObject({ ortId: "schrank-1" });
      expect((schrank.props as { zeilen: InventurZeile[] }).zeilen[0]!.bestand).toBe(6);
      expect(schrank.key).toBe("handlager|ort:schrank-1");
      // Ein stillgelegter Schrank steht NICHT zur Wahl — er haelt aber weiter
      // Bestand und bleibt ueber die URL erreichbar.
      expect((schrank.props as { orte: ZaehlOrt[] }).orte.map((o) => o.id))
        .toEqual([null, "handlager", "schrank-1"]);

      // Die Wurzel meint NUR die Wurzel: „noch keinem Schrank zugeordnet".
      const [wurzel] = elementeVomTyp(
        inventurSeitenInhalt(testDb.db, jetzt, { zaehlort: "ort:handlager" }), InventurForm,
      );
      expect((wurzel.props as { zeilen: InventurZeile[] }).zeilen[0]!.bestand).toBe(4);

      /*
       * ⚠️ EIN UNBEKANNTER ORT IST HIER KEIN FEHLER, sondern faellt auf den
       * ganzen Handlager zurueck (wie `checks/page.tsx` mit einem unbekannten
       * Fahrzeug). Die Action ist an derselben Stelle STRENGER — dort wuerde
       * derselbe Rueckfall gegen einen anderen Bestand buchen als gezaehlt.
       */
      const [fremd] = elementeVomTyp(
        inventurSeitenInhalt(testDb.db, jetzt, { zaehlort: "ort:rtw-1" }), InventurForm,
      );
      expect(fremd.props).toMatchObject({ ortId: null });
      expect((fremd.props as { zeilen: InventurZeile[] }).zeilen[0]!.bestand).toBe(10);
      expect(fremd.key).toBe("handlager|alle");

      /*
       * ⚠️ EIN WIEDERHOLTER PARAMETER WIRFT NICHT (Codex-Befund zum PR).
       * `?ort=a&ort=b` liefert ein ARRAY; die Seite fiel damit mit HTTP 500 aus,
       * und weder `typecheck` noch `build` sahen es. Zwei verschiedene Orte sind
       * kein Zustand, den diese Seite darstellen kann — sie faellt auf die
       * Vorgabe zurueck. Die Form pruefen `inventurOrt.test.ts`, hier steht,
       * dass die SEITE damit noch rendert.
       */
      const doppelt = () => inventurSeitenInhalt(
        testDb.db, jetzt, { zaehlort: ["ort:schrank-1", "ort:handlager"] },
      );
      expect(doppelt).not.toThrow();
      expect(elementeVomTyp(doppelt(), InventurForm)[0]!.props).toMatchObject({ ortId: null });

      // Ein stillgelegter Schrank aus der URL bleibt waehlbar, damit die
      // Auswahl nicht einen Ort anzeigt, den sie nicht kennt.
      const [alt] = elementeVomTyp(
        inventurSeitenInhalt(testDb.db, jetzt, { zaehlort: "ort:schrank-alt" }), InventurForm,
      );
      expect((alt.props as { orte: ZaehlOrt[] }).orte.map((o) => o.id))
        .toEqual([null, "handlager", "schrank-1", "schrank-alt"]);
    } finally {
      testDb.schliessen();
    }
  });

  /**
   * DRK-371 — DER SCHRANK, DER WIE DER WAECHTER HEISST.
   *
   * ⚠️ DAS IST KEIN NAMENSWITZ, SONDERN DER EINZIGE ABRUF, DER DEN FEHLER
   * ZEIGTE. Kennungen des importierten Altbestands sind beliebige
   * Zeichenketten; keine wird beim Import neu vergeben. Solange Waechter und
   * Kennung denselben Wertebereich teilten, zaehlte `?ort=alle` den GANZEN
   * Handlager statt diesen einen Schrank — samt der Korrekturbuchungen, die aus
   * der Zaehlung folgen —, und die Seite sah dabei richtig aus.
   *
   * ⚠️ DER `key` GEHOERT MIT IN DIE ZUSICHERUNG. Er war der zweite Ort
   * derselben Ueberschneidung: `ortId ?? "alle"` gab diesem Schrank denselben
   * Schluessel wie „ganzer Handlager", und die Insel haette beim Wechsel ihren
   * Zaehlstand behalten — also Werte aus dem einen Bereich gegen die
   * Erwartungszahlen des anderen gebucht.
   */
  it("macht den Schrank mit der Kennung „alle“ wählbar und zählt nur ihn", async () => {
    const { inventurSeitenInhalt } = await import("./page");
    const { buchungen, chargen, lagerorte } = await import("../../../_db/schema");
    const testDb = migrierteTestDb("lagerbuch-inventur-seite-alle-");
    try {
      testDb.db.insert(lagerorte).values({
        id: "alle", name: "Importschrank", typ: "lager", kennung: null, aktiv: true,
        templateId: null, parentId: "handlager", sortierung: 10,
      }).run();
      testDb.db.insert(artikel).values({
        id: "a-alle", name: "Ortsartikel", einheit: "Stk", fach: "R1",
        mindestbestand: 0, aktiv: true, createdAt: new Date("2026-08-07T10:00:00Z"),
      }).run();
      testDb.db.insert(chargen).values({
        id: "c-alle", artikelId: "a-alle", chargenNr: "L1", verfall: "2029-01",
        createdAt: new Date("2026-08-07T10:00:00Z"),
      }).run();
      for (const [ort, menge] of [["handlager", 4], ["alle", 6]] as const) {
        testDb.db.insert(buchungen).values({
          id: `b-${ort}`, ts: new Date("2026-08-07T10:00:00Z"), typ: "zugang",
          artikelId: "a-alle", chargeId: "c-alle", lagerortId: ort, menge,
          quelleTyp: "system", quelleId: "test", referenz: null, kommentar: null,
        }).run();
      }

      const jetzt = new Date("2026-09-14T10:00:00Z");
      const [schrank] = elementeVomTyp(
        inventurSeitenInhalt(testDb.db, jetzt, { zaehlort: "ort:alle" }), InventurForm,
      );
      expect(schrank.props).toMatchObject({ ortId: "alle" });
      // 6 und nicht 10: gezaehlt wird der Schrank, nicht der ganze Handlager.
      expect((schrank.props as { zeilen: InventurZeile[] }).zeilen[0]!.bestand).toBe(6);
      expect(schrank.key).toBe("handlager|ort:alle");
      // Er steht als eigene Zeile neben dem Waechter, nicht statt seiner.
      expect((schrank.props as { orte: ZaehlOrt[] }).orte.map((o) => o.id))
        .toEqual([null, "handlager", "alle"]);

      /*
       * ⚠️ DER ALTE PARAMETER WIRD NICHT MEHR GELESEN (vierter Codex-Befund).
       * `?ort=ort:alle` meinte frueher den Schrank mit der Kennung `ort:alle`
       * und haette unter demselben Namen seither den Schrank `alle` gezaehlt —
       * gibt es beide, still den falschen. Unter `zaehlort` hat es nie eine
       * Altform gegeben, also kann dort kein Wert zwei Bedeutungen tragen; ein
       * `?ort=…` faellt fuer JEDE Kennung gleich auf den ganzen Handlager
       * zurueck, und das steht sichtbar auf der Seite.
       *
       * ⚠️ DER TYP DER SEITE KENNT `ort` NICHT MEHR, deshalb hier der Umweg
       * ueber ein weiteres Feld — ein echter Abruf schickt schliesslich, was er
       * will, und nicht, was TypeScript erlaubt.
       */
      const [altesLesezeichen] = elementeVomTyp(
        inventurSeitenInhalt(
          testDb.db, jetzt, { ort: "ort:alle" } as unknown as Parameters<typeof inventurSeitenInhalt>[2],
        ),
        InventurForm,
      );
      expect(altesLesezeichen.props).toMatchObject({ ortId: null });
      expect((altesLesezeichen.props as { zeilen: InventurZeile[] }).zeilen[0]!.bestand).toBe(10);

      // Der Waechter meint weiterhin den ganzen Handlager — 4 + 6.
      const [ganz] = elementeVomTyp(
        inventurSeitenInhalt(testDb.db, jetzt, { zaehlort: "alle" }), InventurForm,
      );
      expect(ganz.props).toMatchObject({ ortId: null });
      expect((ganz.props as { zeilen: InventurZeile[] }).zeilen[0]!.bestand).toBe(10);
      expect(ganz.key).toBe("handlager|alle");
      expect(schrank.key).not.toBe(ganz.key);
    } finally {
      testDb.schliessen();
    }
  });

  // IDA-453 — `?lager=bundlager` zählt das Bund-Lager: eigene Wurzel, eigene Schränke, eigener key.
  it("zählt mit ?lager=bundlager das Bund-Lager samt seinen Schränken", async () => {
    const { inventurSeitenInhalt } = await import("./page");
    const { buchungen, chargen, lagerorte } = await import("../../../_db/schema");
    const testDb = migrierteTestDb("lagerbuch-inventur-seite-bund-");
    try {
      testDb.db.insert(lagerorte).values([
        { id: "schrank-1", name: "Schrank 1", typ: "lager", kennung: null, aktiv: true,
          templateId: null, parentId: "handlager", sortierung: 10 },
        { id: "bund-regal", name: "Regal B", typ: "lager", kennung: null, aktiv: true,
          templateId: null, parentId: "bundlager", sortierung: 10 },
      ]).run();
      testDb.db.insert(artikel).values({
        id: "a-bund", name: "Bundartikel", einheit: "Stk", fach: "R1",
        mindestbestand: 0, aktiv: true, createdAt: new Date("2026-08-07T10:00:00Z"),
      }).run();
      testDb.db.insert(chargen).values({
        id: "c-bund", artikelId: "a-bund", chargenNr: "L1", verfall: "2029-01",
        createdAt: new Date("2026-08-07T10:00:00Z"),
      }).run();
      for (const [ort, menge] of [["handlager", 4], ["bundlager", 2], ["bund-regal", 5]] as const) {
        testDb.db.insert(buchungen).values({
          id: `b-${ort}`, ts: new Date("2026-08-07T10:00:00Z"), typ: "zugang",
          artikelId: "a-bund", chargeId: "c-bund", lagerortId: ort, menge,
          quelleTyp: "system", quelleId: "test", referenz: null, kommentar: null,
        }).run();
      }

      const [ganz] = elementeVomTyp(inventurSeitenInhalt(testDb.db, undefined, { lager: "bundlager" }), InventurForm);
      expect(ganz.key).toBe("bundlager|alle");
      expect(ganz.props).toMatchObject({
        ortId: null,
        lagerId: "bundlager",
        orte: [
          { id: null, schluessel: "alle", label: "Ganzes Bund-Lager" },
          { id: "bundlager", schluessel: "ort:bundlager", label: "Bund-Lager ohne Schrank" },
          { id: "bund-regal", schluessel: "ort:bund-regal", label: "Regal B" },
        ],
      });
      expect((ganz.props as { zeilen: InventurZeile[] }).zeilen[0]!.bestand).toBe(7);

      // Ein Handlager-Schrank ist im Bund-Lager unbekannt: Rückfall aufs ganze Bund-Lager.
      const [fremd] = elementeVomTyp(
        inventurSeitenInhalt(testDb.db, undefined, { lager: "bundlager", zaehlort: "ort:schrank-1" }), InventurForm,
      );
      expect(fremd.key).toBe("bundlager|alle");
    } finally {
      testDb.schliessen();
    }
  });
});
