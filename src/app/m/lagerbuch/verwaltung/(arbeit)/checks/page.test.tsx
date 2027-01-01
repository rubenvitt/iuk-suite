import { readFileSync } from "node:fs";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checks, lagerorte } from "../../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../../_db/testdb";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { ChecksListe, type CheckAnzeigeZeile } from "./ChecksListe";
import ChecksSeite, { checksInhalt, dynamic } from "./page";

const ZEIT = new Date("2026-08-07T10:00:00Z");
let t: TestDb;

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-seite-checks-");
  t.db.insert(lagerorte).values({
    id: "rtw-1",
    name: "RTW 1",
    typ: "fahrzeug",
    kennung: "UE-RK 1234",
    aktiv: true,
    einheitenart: "fahrzeug",
  }).run();
});

afterEach(() => {
  t.schliessen();
});

function checkEintragen({
  id,
  completedAt = ZEIT,
  ergebnis = "[]",
}: {
  id: string;
  completedAt?: Date | null;
  ergebnis?: string;
}) {
  t.db.insert(checks).values({
    id,
    fahrzeugId: "rtw-1",
    quelleTyp: "system",
    quelleId: "test",
    startedAt: ZEIT,
    completedAt,
    ergebnis,
  }).run();
}

function checksMitGleicherSekunde(anzahl: number): void {
  for (let index = 0; index < anzahl; index += 1) {
    checkEintragen({ id: `check-${String(index).padStart(3, "0")}` });
  }
}

function elementeVomTyp(
  wert: ReactNode,
  typ: unknown,
): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (!isValidElement(wert)) return [];
  const treffer = wert.type === typ
    ? [wert as ReactElement<Record<string, unknown>>]
    : [];
  const kinder = (wert.props as { children?: ReactNode }).children;
  return [...treffer, ...elementeVomTyp(kinder, typ)];
}

function istRekursivJsonSicher(wert: unknown): boolean {
  if (
    wert === null
    || typeof wert === "string"
    || typeof wert === "boolean"
  ) return true;
  if (typeof wert === "number") return Number.isFinite(wert);
  if (Array.isArray(wert)) return wert.every(istRekursivJsonSicher);
  if (typeof wert !== "object" || Object.getPrototypeOf(wert) !== Object.prototype) {
    return false;
  }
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
    if (
      !ts.isImportDeclaration(anweisung)
      || !ts.isStringLiteral(anweisung.moduleSpecifier)
    ) continue;
    const klausel = anweisung.importClause;
    if (!klausel || klausel.isTypeOnly) continue;
    const bindungen = klausel.namedBindings;
    if (/^antd\/(?:es|lib)\/table(?:\/|$)/i.test(anweisung.moduleSpecifier.text)) {
      if (
        klausel.name
        || (bindungen && ts.isNamespaceImport(bindungen))
        || (bindungen && ts.isNamedImports(bindungen)
          && bindungen.elements.some((element) => !element.isTypeOnly))
      ) return true;
      continue;
    }
    if (anweisung.moduleSpecifier.text !== "antd") continue;
    if (klausel.name) objektImporte.add(klausel.name.text);
    if (bindungen && ts.isNamespaceImport(bindungen)) {
      objektImporte.add(bindungen.name.text);
    }
    if (bindungen && ts.isNamedImports(bindungen) && bindungen.elements.some((element) =>
      !element.isTypeOnly
      && (element.propertyName?.text ?? element.name.text) === "Table")) {
      return true;
    }
  }

  let tableZugriff = false;
  function besuche(node: ts.Node): void {
    if (
      ts.isPropertyAccessExpression(node)
      && ts.isIdentifier(node.expression)
      && objektImporte.has(node.expression.text)
      && node.name.text === "Table"
    ) {
      tableZugriff = true;
      return;
    }
    if (
      ts.isElementAccessExpression(node)
      && ts.isIdentifier(node.expression)
      && objektImporte.has(node.expression.text)
      && node.argumentExpression !== undefined
      && (
        ts.isStringLiteral(node.argumentExpression)
        || ts.isNoSubstitutionTemplateLiteral(node.argumentExpression)
      )
      && node.argumentExpression.text === "Table"
    ) {
      tableZugriff = true;
      return;
    }
    ts.forEachChild(node, besuche);
  }
  ts.forEachChild(source, besuche);
  return tableZugriff;
}

type ListeProps = Parameters<typeof ChecksListe>[0];

function listeAus(seite: ReactNode): ListeProps {
  const [liste] = elementeVomTyp(seite, ChecksListe);
  if (!liste) throw new Error("Client-Liste der Checks fehlt");
  return liste.props as unknown as ListeProps;
}

const zeilen = (suche: Parameters<typeof checksInhalt>[1] = {}): CheckAnzeigeZeile[] => listeAus(checksInhalt(t.db, suche)).zeilen;
const ergebnis = (teil: object) => JSON.stringify({
  version: 2, positionen: [], artikel: [], geraete: [], flaschen: [], verfall: [], ...teil,
});

describe("Checks-Seite", () => {
  it("ist eine dynamische App-Router-Seite", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(ChecksSeite).toBeTypeOf("function");
  });

  it("prüft die Admin-Berechtigung vor dem ersten Datenbankzugriff", () => {
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/checks/page.tsx",
      "utf8",
    );

    expect(quelle.indexOf("await requireLagerbuchAdmin()"))
      .toBeLessThan(quelle.indexOf("checksInhalt(getDb()"));
  });

  it("schickt nur JSON-sichere Zeilen an die Client-Liste, mit aufgelöster Person", () => {
    checkEintragen({ id: "check-hydration" });

    const props = listeAus(checksInhalt(t.db, {}));
    expect(istRekursivJsonSicher(props)).toBe(true);
    expect(props.zeilen).toEqual([{
      id: "check-hydration", href: "/verwaltung/checks/check-hydration", name: "RTW 1", wer: "System",
      wann: "07.08.2026, 12:00", art: null, offen: [], getan: [], laeuft: false,
    }]);
  });

  it("trennt, was noch zu tun ist, von dem, was beim Check erledigt wurde", () => {
    checkEintragen({
      id: "check-aussage",
      ergebnis: JSON.stringify({
        positionen: [{ sollPositionId: "sp-1", artikelId: "a-1", soll: 4, ist: 3 }],
        artikel: [{
          artikelId: "a-1", sollSumme: 4, istSumme: 2, recordedVorher: 3, korrektur: -2,
          nachfuellGewuenscht: 1, nachfuellGebucht: 1,
        }],
        geraete: [{ geraetId: "g-1", vorhanden: false, zustand: "Defekt", bemerkung: null }],
        flaschen: [{ flascheId: "f-1", druckBar: 10, nennfuelldruckBar: 200 }],
        verfall: [],
      }),
    });

    expect(zeilen()[0]).toMatchObject({
      offen: ["1 fehlt weiter", "1 Flasche wechseln", "1 Gerät auffällig"],
      getan: ["1 nachgefüllt", "2 korrigiert"],
    });
  });

  it("nennt den Check in der Verwaltung und seine Bewegungen", () => {
    checkEintragen({
      id: "check-verwaltung",
      ergebnis: ergebnis({
        art: "verwaltung", artikel: [{ artikelId: "a1", sollSumme: 5, istSumme: 5, ausgesondert: 2, aufgefuellt: 2 }],
      }),
    });

    expect(zeilen()[0]).toMatchObject({ art: "in der Verwaltung", offen: [], getan: ["2 aufgefüllt", "2 ausgesondert"] });
  });

  it("IDA-222: nennt den Kurzcheck beim Namen und zählt nur offene Plomben", () => {
    checkEintragen({
      id: "check-kurz",
      ergebnis: ergebnis({ art: "kurz", plomben: [{ plombeId: "p", intakt: false }, { plombeId: "q", intakt: true }] }),
    });

    expect(zeilen()[0]).toMatchObject({ art: "Kurzcheck", offen: ["1 Plombe offen"] });
  });

  /** Eine ruhige Zeile über einem kaputten Ergebnis wäre das 200, das lügt (§11.5). */
  it("sagt zu einem kaputten Ergebnis „nicht lesbar“, auch solange der Check noch läuft", () => {
    checkEintragen({ id: "check-kaputt", ergebnis: "{das ist kein json" });
    expect(zeilen()[0]?.offen).toEqual(["nicht lesbar"]);

    t.db.delete(checks).run();
    checkEintragen({ id: "check-offen-kaputt", completedAt: null, ergebnis: "{kein json" });
    expect(zeilen({ offen: "1" })[0]).toMatchObject({ laeuft: true, wann: "nicht lesbar" });
  });

  it("zeigt genau die neuesten 50 und sagt nur dann, dass es mehr gibt", () => {
    checksMitGleicherSekunde(50);
    const genau = listeAus(checksInhalt(t.db, {}));
    expect(genau.zeilen).toHaveLength(50);
    expect(genau.mehr).toBe(false);

    checkEintragen({ id: "check-050" });
    const mehr = listeAus(checksInhalt(t.db, {}));
    expect(mehr.zeilen.map((zeile) => zeile.id)).toEqual(
      Array.from({ length: 50 }, (_, index) => `check-${String(50 - index).padStart(3, "0")}`),
    );
    expect(mehr.mehr).toBe(true);
  });

  /** DRK-196: ein laufender Check ist kein Ergebnis. Er steht nur auf Wunsch da und behauptet keinen Befund. */
  it("lässt einen laufenden Check weg und zeigt ihn nur mit gesetztem Filter", () => {
    checkEintragen({ id: "check-fertig" });
    checkEintragen({
      id: "check-offen", completedAt: null,
      ergebnis: ergebnis({
        positionen: [{ sollPositionId: "sp1", artikelId: "a1", soll: 2, ist: 1 }],
        geraete: [{ geraetId: "g-1", vorhanden: false, zustand: "Defekt", bemerkung: null }],
      }),
    });

    for (const offen of [undefined, "0", "true"]) expect(zeilen({ offen }).map((z) => z.id), String(offen)).toEqual(["check-fertig"]);
    const mit = zeilen({ offen: "1" });
    expect(mit.map((z) => z.id).sort()).toEqual(["check-fertig", "check-offen"]);
    expect(mit.find((z) => z.id === "check-offen")).toMatchObject({ laeuft: true, wann: "1 Artikel geprüft", offen: [], getan: [] });
  });

  it("normalisiert ungültige Grenzen vor der Client-Insel und ignoriert sie beim Lesen", () => {
    checkEintragen({ id: "check-trotz-ungueltig" });

    const props = listeAus(checksInhalt(t.db, { von: "  unsinn  ", bis: " 2026-02-31 " }));
    expect(props).toMatchObject({
      fz: "", von: "", bis: "",
      hinweise: [
        "Das Datum in der Adresse ist ungültig und wurde ignoriert.",
        "Das Datum in der Adresse ist ungültig und wurde ignoriert.",
      ],
    });
    expect(props.zeilen.map((zeile) => zeile.id)).toEqual(["check-trotz-ungueltig"]);
  });

  it("behält gültige umgekehrte Grenzen sichtbar und liefert ehrlich keine Zeile", () => {
    checkEintragen({ id: "check-ausserhalb" });

    expect(listeAus(checksInhalt(t.db, { von: "  2026-08-07 ", bis: " 2026-08-01  " }))).toMatchObject({
      von: "2026-08-07", bis: "2026-08-01", zeilen: [],
      hinweise: ["Der Zeitraum ist leer: „von“ liegt nach „bis“."],
    });
  });

  it("grenzt auf eine Einheit ein, ignoriert unbekannte und sortiert die Auswahl deutsch nach Namen", () => {
    t.db.insert(lagerorte).values([
      { id: "fz-z", name: "Zulu", typ: "fahrzeug", kennung: null, aktiv: true },
      { id: "fz-a", name: "Ärztewagen", typ: "fahrzeug", kennung: null, aktiv: true },
    ]).run();
    checkEintragen({ id: "check-rtw" });

    const unbekannt = listeAus(checksInhalt(t.db, { fz: "nicht-vorhanden" }));
    expect(unbekannt.fz).toBe("");
    expect(unbekannt.einheiten.map((e) => e.wert)).toEqual(["fz-a", "rtw-1", "fz-z"]);
    expect(unbekannt.zeilen).toHaveLength(1);
    expect(listeAus(checksInhalt(t.db, { fz: "fz-a" }))).toMatchObject({ fz: "fz-a", zeilen: [] });
  });

  it("verriegelt die directive-freie RSC-Seite gegen direkte antd-Table-Importe", () => {
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/checks/page.tsx",
      "utf8",
    );

    expect(importiertAntdTableDirekt(quelle)).toBe(false);
    expect(importiertAntdTableDirekt('import { Table as Tabelle } from "antd";'))
      .toBe(true);
    expect(importiertAntdTableDirekt(
      'import * as Antd from "antd"; const tabelle = <Antd.Table />;',
    )).toBe(true);
    expect(importiertAntdTableDirekt(
      'import Antd from "antd"; const tabelle = <Antd.Table />;',
    )).toBe(true);
    expect(importiertAntdTableDirekt(
      'import * as Antd from "antd"; const alert = <Antd.Alert />;',
    )).toBe(false);
    expect(importiertAntdTableDirekt(
      'import Antd from "antd"; const alert = <Antd.Alert />;',
    )).toBe(false);
    expect(importiertAntdTableDirekt(
      'import type * as Antd from "antd"; type Props = Antd.TableProps;',
    )).toBe(false);
    expect(importiertAntdTableDirekt(
      'import type Antd from "antd"; type Props = Antd.TableProps;',
    )).toBe(false);
    expect(importiertAntdTableDirekt(
      'import * as Antd from "antd"; const Tabelle = Antd["Table"];',
    )).toBe(true);
    expect(quelle).not.toMatch(/["']use client["']/);
  });
});
