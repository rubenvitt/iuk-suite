// @vitest-environment jsdom

import { act, isValidElement, type ReactElement, type ReactNode } from "react";
import { Card } from "antd";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickElement,
  mount,
  query,
  queryAll,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import {
  artikel,
  fahrzeugTemplates,
  lagerorte,
  templatePositionen,
} from "../../../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../../../_db/testdb";
import { Chip } from "../../../../_ui/Chip";
import { Kachel } from "../../../../_ui/Kachel";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { TemplateAktionen } from "./TemplateAktionen";
import { TemplatePosEditor } from "./TemplatePosEditor";
import {
  VerknuepfteFahrzeugeTable,
  type VerknuepftesFahrzeugDto,
} from "./VerknuepfteFahrzeugeTable";
import VorlageDetailSeite, { dynamic } from "./page";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));

// Der Riegel der Seite ist hier nicht Gegenstand: `lagerbuch/riegel.test.ts`, `e2e/verwaltungsriegel.spec.ts`.
vi.mock("../../../../_lib/zugang", () => ({ requireLagerbuchAdmin: vi.fn() }));

vi.mock("../../../../_db/client", () => ({
  getDb: () => mocks.getDb(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

const NOW = new Date("2026-08-07T12:00:00Z");
const echtesGetComputedStyle = globalThis.getComputedStyle;
let t: TestDb;

function elementeVomTyp(wert: ReactNode, typ: unknown): ReactElement[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (!isValidElement(wert)) return [];
  const treffer = wert.type === typ ? [wert] : [];
  const kinder = (wert.props as { children?: ReactNode }).children;
  return [...treffer, ...elementeVomTyp(kinder, typ)];
}

function istRekursivJsonSicher(wert: unknown): boolean {
  if (wert === null || typeof wert === "string" || typeof wert === "boolean") return true;
  if (typeof wert === "number") return Number.isFinite(wert);
  if (Array.isArray(wert)) return wert.every(istRekursivJsonSicher);
  if (
    typeof wert !== "object"
    || isValidElement(wert)
    || wert instanceof Date
    || Object.getPrototypeOf(wert) !== Object.prototype
  ) return false;
  return Reflect.ownKeys(wert).every((schluessel) =>
    typeof schluessel === "string"
    && istRekursivJsonSicher((wert as Record<string, unknown>)[schluessel]));
}

function importiertAntdTableDirekt(quelle: string): boolean {
  const source = ts.createSourceFile(
    "page.tsx",
    quelle,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const objektImporte = new Set<string>();
  for (const anweisung of source.statements) {
    if (!ts.isImportDeclaration(anweisung) || !ts.isStringLiteral(anweisung.moduleSpecifier)) {
      continue;
    }
    const klausel = anweisung.importClause;
    if (!klausel || klausel.isTypeOnly) continue;
    const bindungen = klausel.namedBindings;
    if (/^antd\/(?:es|lib)\/table(?:\/|$)/i.test(anweisung.moduleSpecifier.text)) return true;
    if (anweisung.moduleSpecifier.text !== "antd") continue;
    if (klausel.name) objektImporte.add(klausel.name.text);
    if (bindungen && ts.isNamespaceImport(bindungen)) objektImporte.add(bindungen.name.text);
    if (bindungen && ts.isNamedImports(bindungen) && bindungen.elements.some((element) =>
      !element.isTypeOnly
      && (element.propertyName?.text ?? element.name.text) === "Table")) return true;
  }

  let gefunden = false;
  function besuche(node: ts.Node): void {
    if (
      ts.isPropertyAccessExpression(node)
      && ts.isIdentifier(node.expression)
      && objektImporte.has(node.expression.text)
      && node.name.text === "Table"
    ) gefunden = true;
    ts.forEachChild(node, besuche);
  }
  ts.forEachChild(source, besuche);
  return gefunden;
}

async function seite(id = "tpl-rtw"): Promise<ReactNode> {
  return VorlageDetailSeite({ params: Promise.resolve({ id }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("getComputedStyle", (element: Element, pseudo?: string | null) => {
    if (pseudo) {
      return { getPropertyValue: () => "" } as unknown as CSSStyleDeclaration;
    }
    return echtesGetComputedStyle(element);
  });
  t = migrierteTestDb("lagerbuch-vorlage-detail-seite-");
  t.db.insert(fahrzeugTemplates).values({
    id: "tpl-rtw",
    name: "RTW Standard",
    aktiv: false,
    createdAt: NOW,
  }).run();
  t.db.insert(lagerorte).values([
    {
      id: "rtw-inaktiv",
      name: "Ersatzwagen",
      typ: "fahrzeug",
      kennung: null,
      aktiv: false,
      templateId: "tpl-rtw",
      // DRK-309: der Zwischenstand aus Migration 0010 — die Seite muss ihn
      // durchreichen und darf ihn nicht unterwegs zu „fahrzeug" machen.
      einheitenart: null,
    },
    {
      id: "rtw-aktiv",
      name: "RTW Nord",
      typ: "fahrzeug",
      kennung: "UE-RK 112",
      aktiv: true,
      templateId: "tpl-rtw",
      einheitenart: "fahrzeug",
    },
    {
      id: "rtw-fremd",
      name: "RTW Fremd",
      typ: "fahrzeug",
      kennung: "UE-RK 999",
      aktiv: true,
      templateId: null,
    },
  ]).run();
  t.db.insert(artikel).values([
    {
      id: "a-aktiv",
      name: "Verbandpäckchen",
      einheit: "Stk.",
      fach: "Handlager A1",
      mindestbestand: 0,
      aktiv: true,
      createdAt: NOW,
    },
    {
      id: "a-inaktiv",
      name: "Altartikel",
      einheit: "Stk.",
      fach: "Handlager Z9",
      mindestbestand: 0,
      aktiv: false,
      createdAt: NOW,
    },
  ]).run();
  t.db.insert(templatePositionen).values({
    id: "tp-1",
    templateId: "tpl-rtw",
    fachLabel: "Fach 2",
    sort: 7,
    artikelId: "a-aktiv",
    soll: 4,
  }).run();
  mocks.getDb.mockReturnValue(t.db);
});

afterEach(async () => {
  await unmount();
  t.schliessen();
  vi.unstubAllGlobals();
});

describe("Vorlagen-Detailseite als Server Component", () => {
  it("ist dynamisch, hat async Params und liefert für unbekannte IDs 404", async () => {
    expect(dynamic).toBe("force-dynamic");
    expect(VorlageDetailSeite).toBeTypeOf("function");
    await expect(seite("fehlt")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("zeigt Pflicht-Rueckweg, Kopf und die drei Bereiche", async () => {
    const inhalt = await seite();
    const kopf = elementeVomTyp(inhalt, SeitenKopf)[0];
    const zurueck = (kopf.props as {
      zurueck?: { titel: string; href: string };
    }).zurueck;
    expect(zurueck).toEqual({ titel: "Alle Vorlagen", href: "/verwaltung/vorlagen" });
    expect((kopf.props as { titel: string }).titel).toBe("RTW Standard");
    expect(elementeVomTyp(
      (kopf.props as { beschreibung: ReactNode }).beschreibung,
      Chip,
    )).toHaveLength(1);

    // Die Zahlen aus dem frueheren Fliesstext stehen jetzt auf den Kacheln,
    // nicht mehr zusaetzlich in der Kopf-Beschreibung (sonst stuende dieselbe
    // Zahl zweimal auf der Seite).
    const kacheln = elementeVomTyp(inhalt, Kachel);
    expect(kacheln.map((k) => (k.props as { beschriftung: ReactNode }).beschriftung)).toEqual([
      "Positionen",
      "Fächer",
      // DRK-309: Eine Vorlage kann auch an Taschen hängen.
      "Einheiten",
    ]);
    expect(kacheln.map((k) => (k.props as { zahl: ReactNode }).zahl)).toEqual([1, 1, 2]);
    // IDA-239 — jede Kachel mit Zahl führt zu ihrer Liste auf der Seite.
    expect(kacheln.map((k) => (k.props as { href?: string }).href))
      .toEqual(["#positionen", "#positionen", "#einheiten"]);

    // IDA-239 — keine Aktionskarte mehr unter der Liste; die Aktionen stehen im Kopf.
    expect(elementeVomTyp(inhalt, Card).map((karte) =>
      (karte.props as { title: string }).title)).toEqual([
      "Positionen",
      "Verknüpfte Einheiten",
    ]);
    expect(elementeVomTyp(
      (kopf.props as { aktionen: ReactNode }).aktionen,
      TemplateAktionen,
    )).toHaveLength(1);
  });

  it("übergibt den Inseln ausschließlich explizite, rekursiv JSON-sichere DTOs", async () => {
    const inhalt = await seite();
    const editor = elementeVomTyp(inhalt, TemplatePosEditor)[0];
    const fahrzeuge = elementeVomTyp(inhalt, VerknuepfteFahrzeugeTable)[0];
    const kopf = elementeVomTyp(inhalt, SeitenKopf)[0];
    const aktionen = elementeVomTyp(
      (kopf.props as { aktionen: ReactNode }).aktionen,
      TemplateAktionen,
    )[0];

    expect(editor.props).toEqual({
      templateId: "tpl-rtw",
      positionen: [{
        id: "tp-1",
        fachLabel: "Fach 2",
        sort: 7,
        artikelId: "a-aktiv",
        artikelName: "Verbandpäckchen",
        einheit: "Stk.",
        handlagerFach: "Handlager A1",
        soll: 4,
        immerZaehlen: false,
        sollMax: null,
      }],
      artikel: [{ id: "a-aktiv", name: "Verbandpäckchen", fach: "Handlager A1" }],
    });
    expect(fahrzeuge.props).toEqual({
      zeilen: [
        { id: "rtw-aktiv", name: "RTW Nord", kennung: "UE-RK 112", aktiv: true,
          einheitenart: "fahrzeug" },
        { id: "rtw-inaktiv", name: "Ersatzwagen", kennung: null, aktiv: false,
          einheitenart: null },
      ],
    });
    expect(aktionen.props).toEqual({
      id: "tpl-rtw",
      name: "RTW Standard",
      aktiv: false,
      fahrzeuge: 2,
    });
    expect([editor.props, fahrzeuge.props, aktionen.props].every(istRekursivJsonSicher)).toBe(true);
  });

  it("importiert und rendert in der RSC keine antd-Tabelle", () => {
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/vorlagen/[id]/page.tsx",
      "utf8",
    );
    expect(quelle).not.toMatch(/^\s*["']use client["']/m);
    expect(importiertAntdTableDirekt(quelle)).toBe(false);
    expect(quelle).not.toMatch(/\brender\s*:/);
    expect(quelle).not.toMatch(/<Table\b|Table\.Column|Card\.Meta|Typography\.Title/);
  });
});

describe("VerknuepfteFahrzeugeTable", () => {
  const ZEILEN: VerknuepftesFahrzeugDto[] = [
    { id: "rtw-aktiv", name: "RTW Nord", kennung: "UE-RK 112", aktiv: true,
      einheitenart: "fahrzeug" },
    { id: "rtw-inaktiv", name: "Ersatzwagen", kennung: null, aktiv: false,
      einheitenart: "tasche" },
    // DRK-309: der Zwischenstand aus Migration 0010 steht auch hier.
    { id: "ohne-art", name: "Altbestand", kennung: null, aktiv: true,
      einheitenart: null },
  ];

  it("rendert die gefüllte Tabelle vollständig mit äußeren Fahrzeug-Links", async () => {
    await mount(<VerknuepfteFahrzeugeTable zeilen={ZEILEN} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(queryAll("thead th").map((zelle) => zelle.textContent)).toEqual([
      "Einheit",
      "Art",
      "Status",
    ]);
    expect(queryAll("tbody tr[data-row-key]").map((zeile) =>
      zeile.getAttribute("data-row-key")))
      .toEqual(["rtw-aktiv", "rtw-inaktiv", "ohne-art"]);
    const links = queryAll<HTMLAnchorElement>("tbody a");
    expect(links.map((link) => ({ href: link.getAttribute("href"), text: link.textContent })))
      .toEqual([
        { href: "/verwaltung/fahrzeuge/rtw-aktiv", text: "RTW Nord (UE-RK 112)" },
        { href: "/verwaltung/fahrzeuge/rtw-inaktiv", text: "Ersatzwagen" },
        { href: "/verwaltung/fahrzeuge/ohne-art", text: "Altbestand" },
      ]);
    /*
     * DRK-309 — die Artspalte, je Zeile ein grauer Chip VOR dem Statuschip.
     * Auch der Zwischenstand traegt Grau und nicht Gelb: er ist erlaubt,
     * Migration 0010 backfillt bewusst nicht (Begruendung in `FahrzeugeListe`).
     */
    expect(queryAll(`tbody [data-statuschip][data-statuschip=neutral]`)
      .map((chip) => chip.textContent))
      .toEqual(["Fahrzeug", "Tasche", "inaktiv", "nicht zugeordnet"]);
    /*
     * ⚠️ ZWEI TRAEGER, EIN NAME (DRK-451). Seit diese Tabelle eine
     * `Kartentabelle` ist, traegt die Beschriftung sowohl die Tabelle als auch
     * die Kartenliste daneben — und das ist RICHTIG, kein doppelter Name:
     * `display: none` nimmt die jeweils verborgene aus dem
     * Zugaenglichkeitsbaum, es hoert also immer nur eine. Fehlte sie an der
     * Kartenliste, haette die schmale Darstellung gar keinen Namen.
     *
     * Die Aussage dieses Falls bleibt „genau EINE Tabelle" — deshalb wird jetzt
     * auf das `table`-Element gezielt statt auf den Namen allein.
     */
    expect(queryAll("table[aria-label='Verknüpfte Einheiten']")).toHaveLength(1);
    expect(queryAll("ul[aria-label='Verknüpfte Einheiten']")).toHaveLength(1);
    expect(queryAll(".ant-pagination")).toHaveLength(0);
  });

  it("zeigt einen festen Leertext und hält die Spalten statisch in der Client-Insel", async () => {
    await mount(<VerknuepfteFahrzeugeTable zeilen={[]} />);
    expect(document.body.textContent).toContain("Keine Einheit nutzt diese Vorlage.");

    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/vorlagen/[id]/VerknuepfteFahrzeugeTable.tsx",
      "utf8",
    );
    expect(quelle).toMatch(/^\s*["']use client["'];/);
    expect(quelle).toMatch(/const\s+SPALTEN[^=]*=/);
    // `pagination={false}` und `scroll={{ x: "max-content" }}` standen bis zur
    // Umstellung auf `@/core/tabelle` hier im Quelltext. Beides ist jetzt
    // Vorgabe der `Datentabelle`; geprueft wird die WIRKUNG am DOM.
    expect(quelle).toMatch(/rowKey="id"/);
    await unmount();

    await mount(<VerknuepfteFahrzeugeTable zeilen={ZEILEN} />);
    expect(queryAll(".ant-pagination")).toHaveLength(0);
    expect(query<HTMLTableElement>("table").style.width).toBe("max-content");
  });

  /**
   * ⚠️ DER BEWEIS, DASS DIE STATUSSPALTE UEBER DAS FELD ORDNET, NICHT UEBER DIE
   * ZELLE: fuer ein aktives Fahrzeug ist die Zelle LEER — ein Vergleich ueber
   * den Zellinhalt haette hier gar nichts zu vergleichen.
   */
  it("sortiert den Status über das Feld, aktive Fahrzeuge zuerst", async () => {
    await mount(<VerknuepfteFahrzeugeTable zeilen={ZEILEN} />);

    const kopf = queryAll<HTMLElement>("thead th")
      .find((th) => (th.textContent ?? "").includes("Status"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-column-sorters")!);

    expect(queryAll("tbody tr[data-row-key]").map((zeile) =>
      zeile.getAttribute("data-row-key")))
      .toEqual(["rtw-aktiv", "ohne-art", "rtw-inaktiv"]);
  });

  /**
   * DRK-309 — die Art ordnet ueber ihre BESCHRIFTUNG, nicht ueber den
   * Datenbankwert.
   *
   * ⚠️ DER UNTERSCHIED IST GENAU DER ZWISCHENSTAND. Ueber das Feld sortiert
   * landete `null` je nach Vergleich immer ganz vorn oder ganz hinten, und
   * „nicht zugeordnet" stuende dann nicht dort, wo ein Leser es alphabetisch
   * sucht. `einheitenartLabel` macht aus den drei Zustaenden drei Woerter, und
   * die ordnen sich wie jede andere Textspalte: Fahrzeug · nicht zugeordnet ·
   * Tasche.
   */
  it("sortiert die Art über ihre Beschriftung — mit dem Zwischenstand dazwischen", async () => {
    await mount(<VerknuepfteFahrzeugeTable zeilen={ZEILEN} />);

    const kopf = queryAll<HTMLElement>("thead th")
      .find((th) => (th.textContent ?? "").includes("Art"));
    await clickElement(kopf!.querySelector<HTMLElement>(".ant-table-column-sorters")!);

    expect(queryAll("tbody tr[data-row-key]").map((zeile) =>
      zeile.getAttribute("data-row-key")))
      .toEqual(["rtw-aktiv", "ohne-art", "rtw-inaktiv"]);
  });
});
