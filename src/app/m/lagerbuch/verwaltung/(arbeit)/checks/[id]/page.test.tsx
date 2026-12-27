import { Alert, Card } from "antd";
import { readFileSync } from "node:fs";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import type { CheckDetail } from "../../../../_lib/lesepfade/checks";
import { Kachel } from "../../../../_ui/Kachel";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import {
  CheckDetailTabellen,
  type CheckDetailTabellenProps,
} from "./CheckDetailTabellen";
import CheckDetailSeite, { checkDetailInhalt, dynamic } from "./page";
import { nachfuellungWeichtAb } from "./abweichungen";

const BASIS: CheckDetail = {
  id: "chk-1",
  fahrzeugId: "rtw-1",
  fahrzeugName: "RTW 1",
  fahrzeugKennung: "MS-1",
  fahrzeugEinheitenart: "fahrzeug",
  quelleId: "111-111",
  wer: "Anna Beispiel",
  startedAt: new Date("2026-06-15T09:00:00Z"),
  completedAt: new Date("2026-06-15T10:00:00Z"),
  positionen: [],
  artikel: [],
  geraete: [],
  fremdeGeraete: [],
  bzGeraete: [],
  flaschen: [],
  verfall: [],
  altFormat: false,
  art: "voll",
  plomben: [],
  kommentar: null,
  fahrzeugPruefung: null,
  unlesbar: false,
  offen: false,
  hatZwischenstand: false,
  summe: {
    positionen: 0,
    nachgefuellt: 0,
    korrigiert: 0,
    offen: 0,
    geraeteAuffaellig: 0,
    flaschenAuffaellig: 0,
    nichtBewertbar: 0,
    flaschenAbgelaufen: 0,
    altFormat: false,
    unlesbar: false,
    verfallAuffaellig: 0,
  },
};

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

function textVon(wert: ReactNode): string {
  if (typeof wert === "string" || typeof wert === "number") return String(wert);
  if (Array.isArray(wert)) return wert.map(textVon).join("");
  if (!isValidElement(wert)) return "";
  return textVon((wert.props as { children?: ReactNode }).children);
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

function tabellenAus(seite: ReactNode): CheckDetailTabellenProps {
  const [tabellen] = elementeVomTyp(seite, CheckDetailTabellen);
  if (!tabellen) throw new Error("Client-Tabellen des Check-Details fehlen");
  return tabellen.props as CheckDetailTabellenProps;
}

function gefuellterCheck(): CheckDetail {
  return {
    ...BASIS,
    artikel: [{
      artikelId: "a1", artikelName: "Verband", einheit: "Stk.",
      sollSumme: 2, istSumme: 1, recordedVorher: 1,
      korrektur: 0, nachfuellGebucht: 0, offen: 1,
      ausgesondert: 0, zurueckgelegt: 0, aufgefuellt: 0,
    }],
    positionen: [{
      id: "sp1", fachLabel: "Fach 1", artikelId: "a1",
      artikelName: "Verband", einheit: "Stk.", soll: 2, ist: 1, sollMax: null, box: 0, istAufgedeckt: null,
    }],
    geraete: [{
      geraetId: "g1", name: "Monitor", typ: "medizin",
      vorhanden: true, zustand: "In Ordnung", bemerkung: null, selbsttest: null, abgelaufen: false,
    }],
    flaschen: [{
      flascheId: "f1", name: "O2", druckBar: 180,
      nennfuelldruckBar: 200, prozent: 90, ampel: "gruen", niedrig: false, verfall: null, getauscht: false, abgelaufen: false,
    }],
    verfall: [{
      artikelId: "a1", artikelName: "Verband", verfall: "2027-12",
      ampel: "gruen", abgelaufen: false, text: "haltbar",
    }],
  };
}

describe("Check-Detailseite", () => {
  it("ist eine dynamische App-Router-Seite mit async Params", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(CheckDetailSeite).toBeTypeOf("function");
  });

  it("schickt alle fünf Tabellen als rekursiv JSON-sichere Anzeige-DTOs zur Client-Insel", () => {
    const props = tabellenAus(checkDetailInhalt(gefuellterCheck()));
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/checks/[id]/page.tsx",
      "utf8",
    );

    expect(importiertAntdTableDirekt(quelle)).toBe(false);
    expect(istRekursivJsonSicher(props)).toBe(true);
    expect([
      props.abgleichZeilen,
      props.nachfuellZeilen,
      props.geraeteZeilen,
      props.flaschenZeilen,
      props.verfallZeilen,
    ].map((zeilen) => Object.keys(zeilen[0]))).toEqual([
      // Die `…Zahl`-Felder sind die Rohwerte, ueber die die Spalten sortieren
      // — die `…Text`-Felder daneben sind `String(…)` und ordneten „10" vor
      // „2". Beide sind JSON-sichere Skalare und ueberschreiten die RSC-Grenze
      // genauso wie vorher der Text allein.
      [
        "id", "artikel", "sollText", "istText", "korrekturText",
        "nachgefuelltText", "sollZahl", "istZahl", "korrekturZahl",
        "nachgefuelltZahl", "offenZahl", "offenChip",
      ],
      [
        "id", "fachText", "artikelText", "einheitText", "sollText", "istText",
        "sollZahl", "istZahl", "lueckeZahl", "zuVielZahl", "lueckeChip", "vermerkText",
      ],
      ["id", "name", "vorhandenChip", "zustandChip", "bemerkungText"],
      ["id", "name", "druck", "druckZahl", "fuellstandChip", "etikettChip"],
      ["id", "artikel", "verfallText", "statusChip"],
    ]);
  });

  describe("Verwaltungscheck", () => {
    const bewegt = (): CheckDetail => ({
      ...gefuellterCheck(),
      art: "verwaltung",
      kommentar: "Nach dem Einsatz geprüft",
      artikel: [{
        ...gefuellterCheck().artikel[0]!, ausgesondert: 2, zurueckgelegt: 1, aufgefuellt: 3,
      }],
    });

    it("nennt die Art im Kopf und zeigt den Kommentar als Absatz", () => {
      const seite = checkDetailInhalt(bewegt());
      const kopf = textVon(elementeVomTyp(seite, SeitenKopf)[0].props.beschreibung as ReactNode);

      expect(kopf).toMatch(/^Verwaltungscheck/);
      expect(textVon(seite)).toContain("Nach dem Einsatz geprüft");
    });

    it("schaltet die Bewegungsspalten nur ein, wenn irgendein Wert über null liegt", () => {
      const mit = tabellenAus(checkDetailInhalt(bewegt()));
      expect(mit.bewegungsSpalten).toBe(true);
      expect(mit.abgleichZeilen[0]).toMatchObject({
        ausgesondertZahl: 2, zurueckgelegtZahl: 1, aufgefuelltZahl: 3,
      });

      const ohne = tabellenAus(checkDetailInhalt({ ...bewegt(), artikel: gefuellterCheck().artikel }));
      expect(ohne.bewegungsSpalten).toBe(false);
      expect(ohne.abgleichZeilen[0]).not.toHaveProperty("ausgesondertZahl");
    });

    it("nennt die Ist-Spalte des Abgleichs nur beim Verwaltungscheck „gebucht“", () => {
      expect(tabellenAus(checkDetailInhalt(bewegt())).istGebucht).toBe(true);
      expect(tabellenAus(checkDetailInhalt(gefuellterCheck())).istGebucht).toBe(false);
    });

    it("zeigt ohne Kommentar keinen Absatz", () => {
      expect(textVon(checkDetailInhalt({ ...bewegt(), kommentar: null })))
        .not.toContain("Nach dem Einsatz");
    });
  });

  it("zeigt die vier Nachweis-Kennzahlen aus der Check-Summe mit ihren Signaltönen", () => {
    const check: CheckDetail = {
      ...BASIS,
      summe: {
        ...BASIS.summe,
        positionen: 8,
        nachgefuellt: 3,
        korrigiert: 2,
        offen: 1,
      },
    };

    const kacheln = elementeVomTyp(checkDetailInhalt(check), Kachel);
    expect(kacheln).toHaveLength(4);
    expect(kacheln.map((kachel) => {
      const props = kachel.props as {
        zahl: ReactNode;
        beschriftung: ReactNode;
        ton?: string;
      };
      return {
        zahl: props.zahl,
        beschriftung: props.beschriftung,
        ton: props.ton,
      };
    })).toEqual([
      { zahl: 8, beschriftung: "geprüfte Positionen", ton: undefined },
      { zahl: 3, beschriftung: "nachgefüllt", ton: "rot" },
      { zahl: 2, beschriftung: "korrigiert", ton: "gelb" },
      { zahl: 1, beschriftung: "fehlt weiterhin", ton: "rot" },
    ]);

    expect(elementeVomTyp(checkDetailInhalt(BASIS), Kachel).map((kachel) =>
      (kachel.props as { ton?: string }).ton)).toEqual([
      undefined, "ok", "ok", "ok",
    ]);
  });

  it("lässt die Kacheln mit einer Zahl über null zu ihrem Abschnitt springen (IDA-236)", () => {
    const summe = { ...BASIS.summe, positionen: 8, nachgefuellt: 3, korrigiert: 0, offen: 1 };
    const hrefs = (c: CheckDetail) => elementeVomTyp(checkDetailInhalt(c), Kachel)
      .map((kachel) => (kachel.props as { href?: string }).href);

    expect(hrefs({ ...BASIS, summe })).toEqual([
      undefined, "#abschnitt-nachfuellung", undefined, "#abschnitt-abgleich",
    ]);
    // Im Altformat gibt es die Zeilen nicht, zu denen gesprungen wuerde.
    expect(hrefs({ ...BASIS, altFormat: true, summe: { ...summe, altFormat: true } }))
      .toEqual([undefined, undefined, undefined, undefined]);
  });

  it("reicht die ganz gezeigten Abschnitte aus der Adresse an die Insel (IDA-236)", () => {
    expect(tabellenAus(checkDetailInhalt(gefuellterCheck())).alleAnfangs).toEqual([]);
    expect(tabellenAus(checkDetailInhalt(gefuellterCheck(), ["geraete"])).alleAnfangs)
      .toEqual(["geraete"]);
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/checks/[id]/page.tsx",
      "utf8",
    );
    expect(quelle).toMatch(/checkDetailInhalt\(check, alleAusAdresse\(alle\)\)/);
  });

  it("bereitet Abgleich und Nachfüllung mit ihren verschiedenen Auflösungen vor", () => {
    const check: CheckDetail = {
      ...BASIS,
      artikel: [{
        artikelId: "a1", artikelName: "Verband", einheit: "Stk.",
        sollSumme: 4, istSumme: 2, recordedVorher: 1,
        korrektur: 1, nachfuellGebucht: 1, offen: 1,
        ausgesondert: 0, zurueckgelegt: 0, aufgefuellt: 0,
      }],
      positionen: [{
        id: "sp-7", fachLabel: "Fach 7", artikelId: "a1",
        artikelName: "Verband", einheit: "Stk.", soll: 4, ist: 2, sollMax: null, box: 0, istAufgedeckt: null,
      }],
    };

    const props = tabellenAus(checkDetailInhalt(check));

    expect(props.abgleichZeilen).toEqual([{
      id: "a1",
      artikel: "Verband",
      sollText: "4",
      istText: "2",
      korrekturText: "1",
      nachgefuelltText: "1",
      sollZahl: 4,
      istZahl: 2,
      korrekturZahl: 1,
      nachgefuelltZahl: 1,
      offenZahl: 1,
      offenChip: { ton: "rot", zeichen: "warnung", text: "fehlt 1" },
    }]);
    expect(props.nachfuellZeilen).toEqual([{
      id: "sp-7",
      fachText: "Fach 7",
      artikelText: "Verband",
      einheitText: "Stk.",
      sollText: "4",
      istText: "2",
      sollZahl: 4,
      istZahl: 2,
      lueckeZahl: 2,
      zuVielZahl: 0,
      lueckeChip: { ton: "rot", zeichen: "warnung", text: "2 fehlten" },
      vermerkText: null,
    }]);
  });

  it("nennt eine nach dem Aufdecken geänderte Zählung und macht die Zeile zur Abweichung (IDA-442)", () => {
    const check: CheckDetail = {
      ...BASIS,
      positionen: [{
        id: "sp-8", fachLabel: "Fach 8", artikelId: "a1",
        artikelName: "Verband", einheit: "Stk.", soll: 4, ist: 4, sollMax: null, box: 0, istAufgedeckt: 2,
      }],
    };

    const zeile = tabellenAus(checkDetailInhalt(check)).nachfuellZeilen[0];

    expect(zeile.vermerkText).toBe("erst 2");
    expect(zeile.lueckeChip.text).toBe("vollständig");
    expect(nachfuellungWeichtAb(zeile)).toBe(true);
  });

  it("ordnet Überbestand als eigenen Zustand ein, gegen „OK bis“ gerechnet (IDA-243)", () => {
    const pos = (id: string, soll: number, ist: number, sollMax: number | null, box = 0) => ({
      id, fachLabel: "Fach 1", artikelId: id, artikelName: id, einheit: "Stk.",
      soll, ist, sollMax, box, istAufgedeckt: null,
    });
    const check: CheckDetail = {
      ...BASIS,
      positionen: [
        pos("ohne-bereich", 2, 8, null),
        pos("im-bereich", 2, 4, 4),
        pos("ueber-bereich", 2, 7, 4, 3),
      ],
    };

    const zeilen = tabellenAus(checkDetailInhalt(check)).nachfuellZeilen;

    expect(zeilen.map((z) => [z.id, z.sollText, z.zuVielZahl, z.lueckeChip.text, z.lueckeChip.ton])).toEqual([
      ["ohne-bereich", "2", 6, "6 zu viel", "gelb"],
      ["im-bereich", "2–4", 0, "vollständig", "ok"],
      ["ueber-bereich", "2–4", 3, "3 zu viel · 3 in Box", "gelb"],
    ]);
  });

  it("unterscheidet nicht erfasste, bekannte und fremde Gerätezustände", () => {
    const check: CheckDetail = {
      ...BASIS,
      geraete: [
        {
          geraetId: "g-null", name: "Absaugpumpe", typ: "medizin",
          vorhanden: true, zustand: null, bemerkung: null, selbsttest: null, abgelaufen: false,
        },
        {
          geraetId: "g-fremd", name: "Monitor", typ: "medizin",
          vorhanden: false, zustand: "Sonderprüfung", bemerkung: "Werkstatt informieren", selbsttest: null, abgelaufen: false,
        },
        {
          geraetId: "g-defekt", name: "Spineboard", typ: "objekt",
          vorhanden: true, zustand: "Defekt", bemerkung: null, selbsttest: null, abgelaufen: false,
        },
        {
          geraetId: "g-spuren", name: "Tragestuhl", typ: "objekt",
          vorhanden: true, zustand: "Gebrauchsspuren", bemerkung: null, selbsttest: null, abgelaufen: false,
        },
      ],
    };

    const zeilen = tabellenAus(checkDetailInhalt(check)).geraeteZeilen;

    expect(zeilen.map((zeile) => zeile.id)).toEqual([
      "g-null", "g-fremd", "g-defekt", "g-spuren",
    ]);
    expect(zeilen.map((zeile) => zeile.zustandChip)).toEqual([
      { ton: "grau", zeichen: null, text: "nicht erfasst" },
      { ton: "grau", zeichen: null, text: "Sonderprüfung" },
      { ton: "rot", zeichen: null, text: "Defekt" },
      { ton: "gelb", zeichen: null, text: "Gebrauchsspuren" },
    ]);
    expect(zeilen[1].vorhandenChip)
      .toEqual({ ton: "rot", zeichen: "warnung", text: "fehlt" });
    expect(zeilen[0].bemerkungText).toBe("—");
    expect(zeilen[1].bemerkungText).toBe("Werkstatt informieren");
  });

  it("ein abgelaufener Erste-Hilfe-Kasten ist eine Abweichung, auch wenn er in Ordnung aussah (IDA-461)", () => {
    const check: CheckDetail = {
      ...BASIS,
      geraete: [{
        geraetId: "g-eh", name: "KFZ-Verbandkasten", typ: "objekt",
        vorhanden: true, zustand: "In Ordnung", bemerkung: null, selbsttest: null, abgelaufen: true,
      }],
    };
    expect(tabellenAus(checkDetailInhalt(check)).geraeteZeilen[0].zustandChip)
      .toEqual({ ton: "rot", zeichen: "warnung", text: "In Ordnung · abgelaufen" });
  });

  it("zeigt ein gescanntes Gerät einer anderen Einheit als falsches Gerät mit seinem Ort (IDA-447)", () => {
    const check: CheckDetail = {
      ...BASIS,
      fremdeGeraete: [{ geraetId: "g-aed", name: "AED", ort: "KTW 2" }],
    };

    const zeilen = tabellenAus(checkDetailInhalt(check)).geraeteZeilen;

    expect(zeilen).toEqual([{
      id: "fremd:g-aed",
      name: "AED",
      vorhandenChip: { ton: "rot", zeichen: "warnung", text: "falsches Gerät" },
      zustandChip: { ton: "grau", zeichen: null, text: "gehört zu KTW 2" },
      bemerkungText: "—",
    }]);
  });

  it("stellt die drei Sauerstoff-Nullzweige ohne erfundene Messwerte dar", () => {
    const check: CheckDetail = {
      ...BASIS,
      flaschen: [
        {
          flascheId: "f-ohne-druck", name: "O2 ungemessen",
          druckBar: null, nennfuelldruckBar: 300,
          prozent: null, ampel: null, niedrig: false, verfall: null, getauscht: false, abgelaufen: false,
        },
        {
          flascheId: "f-ohne-nenn", name: "O2 ohne Nennwert",
          druckBar: 150, nennfuelldruckBar: null,
          prozent: null, ampel: null, niedrig: false, verfall: null, getauscht: false, abgelaufen: false,
        },
        {
          flascheId: "f-bewertet", name: "O2 bewertet",
          druckBar: 150, nennfuelldruckBar: 300,
          prozent: 50, ampel: "gruen", niedrig: false, verfall: null, getauscht: false, abgelaufen: false,
        },
      ],
    };

    const zeilen = tabellenAus(checkDetailInhalt(check)).flaschenZeilen;

    expect(zeilen).toEqual([
      {
        id: "f-ohne-druck",
        name: "O2 ungemessen",
        druck: { darstellung: "chip", text: "nicht gemessen", ton: "grau" },
        // ⚠️ `null`, nicht 0: „nicht gemessen" ist FEHLEND, und `nachZahl`
        // sortiert Fehlendes ans Ende statt an den Anfang der Skala.
        druckZahl: null,
        fuellstandChip: { ton: "grau", zeichen: null, text: "nicht gemessen" },
        etikettChip: null,
      },
      {
        id: "f-ohne-nenn",
        name: "O2 ohne Nennwert",
        druck: { darstellung: "mono", text: "150 bar", ton: null },
        druckZahl: 150,
        fuellstandChip: {
          ton: "grau", zeichen: null, text: "Nennfülldruck unbekannt",
        },
        etikettChip: null,
      },
      {
        id: "f-bewertet",
        name: "O2 bewertet",
        druck: { darstellung: "mono", text: "150 bar", ton: null },
        druckZahl: 150,
        fuellstandChip: { ton: "ok", zeichen: null, text: "50 %" },
        etikettChip: null,
      },
    ]);
  });

  it("erklärt Gegen-heute-Bewertung und Altformat mit äußerem Rückweg", () => {
    const check: CheckDetail = {
      ...BASIS,
      altFormat: true,
      summe: { ...BASIS.summe, altFormat: true },
    };
    const seite = checkDetailInhalt(check);

    const koepfe = elementeVomTyp(seite, SeitenKopf);
    expect(koepfe).toHaveLength(1);
    expect(koepfe[0].props).toMatchObject({ titel: "RTW 1 · Fahrzeug · MS-1" });
    const zurueck = (koepfe[0].props as {
      zurueck?: { titel: string; href: string };
    }).zurueck;
    expect(zurueck).toEqual({ titel: "Durchgeführte Checks", href: "/verwaltung/checks" });
    // ⚠️ BEIDE AMPELN, seit der Wechselwert einstellbar ist (DRK-308): auch die
    // Sauerstoff-Zeile rechnet gegen die heutige Vorgabe. Ein Hinweis, der nur
    // eine der beiden nennt, behauptet Vollständigkeit.
    //
    // IDA-236: der Satz steht nur, wo eine der beiden Ampeln unten steht — der
    // Altcheck hier traegt keine Zeilen, also auch keine Ampel.
    const kopfText = (c: CheckDetail) => textVon(
      elementeVomTyp(checkDetailInhalt(c), SeitenKopf)[0].props.beschreibung as ReactNode,
    );
    expect(kopfText(check)).not.toMatch(/Ampel/);
    for (const mitAmpel of [
      { ...BASIS, verfall: gefuellterCheck().verfall },
      { ...BASIS, flaschen: gefuellterCheck().flaschen },
    ]) {
      const beschreibung = kopfText(mitAmpel);
      expect(beschreibung).toMatch(/heute geltenden Vorgaben gerechnet/i);
      expect(beschreibung).toMatch(/Verfall- und Sauerstoff-Ampel/i);
    }

    const alerts = elementeVomTyp(seite, Alert);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].props).toMatchObject({
      type: "warning",
      showIcon: false,
      title: "Dieser Check stammt aus dem alten Format. Die Einzelpositionen sind darin nicht enthalten; die Summen unten sind vollständig.",
    });

    expect(tabellenAus(seite).nachfuellLeertext)
      .toBe("Dieser Check stammt aus dem alten Format — Einzelpositionen sind darin nicht enthalten.");
  });

  it("nennt im Kopf die Art der Einheit, auch im Zwischenstand", () => {
    /**
     * DRK-309, Reviewrunde 11. `lagerorte.name` traegt keinen
     * Eindeutigkeitsschluessel: ein Fahrzeug und eine Tasche duerfen
     * „Betreuung" heissen, und ein Kopf aus blossem Namen laesst dann offen,
     * zu welcher von beiden dieser Check gehoert. Der Zwischenstand
     * (`einheitenart === null`, Migration 0010) faellt auf das neutrale Wort
     * zurueck und NIE auf „Fahrzeug" — sonst behauptet die Seite eine
     * Zuordnung, die niemand getroffen hat.
     */
    const kopfTitel = (check: CheckDetail) => {
      const koepfe = elementeVomTyp(checkDetailInhalt(check), SeitenKopf);
      return (koepfe[0].props as { titel: string }).titel;
    };

    expect(kopfTitel({
      ...BASIS,
      fahrzeugName: "Betreuung",
      fahrzeugKennung: null,
      fahrzeugEinheitenart: "tasche",
    })).toBe("Betreuung · Tasche");

    expect(kopfTitel({
      ...BASIS,
      fahrzeugName: "Betreuung",
      fahrzeugKennung: "MS-4",
      fahrzeugEinheitenart: null,
    })).toBe("Betreuung · nicht zugeordnet · MS-4");
  });

  it("zeigt den Schritt „Fahrzeug“ mit jedem Punkt und dem Kilometerstand (IDA-449)", () => {
    const karte = (check: CheckDetail) => elementeVomTyp(checkDetailInhalt(check), Card)
      .find((c) => c.props["data-rolle"] === "check-fahrzeug");
    expect(karte(BASIS)).toBeUndefined();

    const k = karte({
      ...BASIS,
      fahrzeugPruefung: {
        art: "fahrzeug",
        punkte: [
          { punkt: "oel", antwort: "nachgefuellt" },
          { punkt: "licht", antwort: "mangel", bemerkung: "Blinker hinten links" },
          { punkt: "kraftstoff", antwort: "ok", stufe: "halb" },
        ],
        km: 84_210,
        kmAkte: "uebernommen",
      },
    })!;
    expect(k.props.title).toBe("Fahrzeug");
    const zeilen = elementeVomTyp(k.props.children as ReactNode, "li").map((li) => textVon(li));
    expect(zeilen).toEqual([
      "Öl: nachgefüllt",
      "Licht: Mangel: Blinker hinten links",
      "Kraftstoff: Tank ½",
      "Kilometerstand: 84.210 km, in die Fahrzeugakte übernommen",
    ]);

    const anhaenger = karte({
      ...BASIS,
      fahrzeugPruefung: { art: "anhaenger", punkte: [{ punkt: "kupplung", antwort: "ok" }] },
    })!;
    expect(anhaenger.props.title).toBe("Anhänger");
    expect(elementeVomTyp(anhaenger.props.children as ReactNode, "li").map((li) => textVon(li)))
      .toEqual(["Kupplung: in Ordnung"]);
  });

  it("kennzeichnet ein unlesbares Ergebnis, statt 0 Positionen zu behaupten", () => {
    /**
     * §11.5, Zustand 27. Ohne diese Meldung sieht ein Check mit zerstoertem
     * `ergebnis` aus wie einer, bei dem nichts zu tun war — die teuerste Sorte
     * 200. Nach dem Cutover sucht jemand einen Datenfehler, wo ein
     * Anzeigezustand fehlt.
     */
    const seite = checkDetailInhalt({ ...BASIS, unlesbar: true });

    const alerts = elementeVomTyp(seite, Alert);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].props).toMatchObject({ type: "warning", showIcon: false });
    // ⚠️ NIE `type="error"`: `colorError === colorPrimary === #c8000f`, ein roter
    // Alert saehe hier aus wie eine Primaeraktion (§6.6.5).
    expect(alerts[0].props.type).not.toBe("error");
    expect(String(alerts[0].props.title)).toMatch(/^Ergebnis unlesbar/);

    // Und KEINE der fuenf Tabellen darunter darf der Meldung widersprechen:
    // „Keine Geraete in diesem Check." ist eine Tatsachenbehauptung, die hier
    // niemand pruefen konnte — genauso wenig wie „Keine Einzelposition
    // erfasst.". EIN Text fuer alle fuenf, weil es EINE Ursache ist.
    expect(tabellenAus(seite).ersatzLeertext).toMatch(/nicht lesbar/i);
  });

  it("nimmt bei unlesbarem Ergebnis ALLEN fuenf Tabellen die Tatsachenbehauptung", () => {
    /**
     * Review-Fund (Minor 3): angepasst war zunaechst nur der Nachfuell-Leertext.
     * Danebenstanden weiter „Keine Positionen erfasst.", „Keine Geraete in
     * diesem Check.", „Keine Flaschen in diesem Check." und „Keine
     * Verfallsangabe in diesem Check." — vier Saetze, die etwas behaupten, was
     * bei zerstoertem `ergebnis` niemand geprueft hat. Die Begruendung, die
     * `nachfuellLeertext` geaendert hat, gilt fuer sie wortgleich.
     */
    const unlesbar = tabellenAus(checkDetailInhalt({ ...BASIS, unlesbar: true }));
    expect(unlesbar.ersatzLeertext).toBeTruthy();

    // Die Gegenprobe: ein lesbarer Check bekommt KEINE Ueberschreibung, seine
    // Tabellen sagen weiter „Keine Geraete in diesem Check." — was dort ja auch
    // stimmt.
    expect(tabellenAus(checkDetailInhalt(BASIS)).ersatzLeertext).toBeFalsy();
    // Und das Altformat behaelt seinen eigenen, anderen Nachfuell-Text.
    const alt = tabellenAus(checkDetailInhalt({
      ...BASIS, altFormat: true, summe: { ...BASIS.summe, altFormat: true },
    }));
    expect(alt.ersatzLeertext).toBeFalsy();
    expect(alt.nachfuellLeertext).toMatch(/alten Format/);
  });

  it("meldet NICHTS fuer einen lesbaren Check mit 0 Positionen", () => {
    // Die Abgrenzung, an der die ganze Aenderung haengt: ein Check, der wirklich
    // nichts zu melden hatte, ist ein gueltiger Zustand und bekommt KEINE
    // Warnung. `BASIS` ist genau das — leere Listen, `unlesbar: false`.
    expect(elementeVomTyp(checkDetailInhalt(BASIS), Alert)).toHaveLength(0);
  });

  it("kennzeichnet einen laufenden Check, statt 0 Positionen zu behaupten", () => {
    /**
     * DRK-196 — DIE DRITTE URSACHE FUER LEERE LISTEN. Ein Check ohne Ergebnis
     * ist ein vom Schema vorgesehener Zustand (§4.4), kein Ausfall. Ohne diese
     * Meldung zeigt die Seite „0 Positionen" und sieht damit aus wie ein
     * abgeschlossener Check, bei dem nichts zu tun war — dieselbe luegende 200
     * wie bei Zustand 27, nur aus anderer Ursache.
     */
    const seite = checkDetailInhalt({ ...BASIS, offen: true });

    const alerts = elementeVomTyp(seite, Alert);
    expect(alerts).toHaveLength(1);
    /*
     * ⛔ `info`, NICHT `warning`: die beiden Nachbarmeldungen melden einen
     * Ausfall bzw. eine Einschraenkung, diese einen normalen Zwischenstand.
     * Eine Warnfarbe machte aus „laeuft noch" einen Befund, dem jemand nachgeht.
     */
    expect(alerts[0].props).toMatchObject({ type: "info", showIcon: false });
    // ⚠️ Und erst recht nicht `error` (§6.6.5): `colorError === colorPrimary`.
    expect(alerts[0].props.type).not.toBe("error");
    expect(String(alerts[0].props.title)).toMatch(/^Dieser Check läuft noch/);
  });

  it("widerspricht sich bei einem laufenden Check nicht selbst", () => {
    /**
     * DRK-196, Codex-Review zu PR #210 (P2). Die Meldung allein reichte nicht:
     * darunter standen weiter „0 geprüfte Positionen" und „Keine Geräte in
     * diesem Check." — TATSACHENBEHAUPTUNGEN, die niemand geprueft hat, direkt
     * unter dem Satz, es sei noch nichts erfasst worden. Das ist derselbe
     * luegende Nullzustand, gegen den der Vorgang antrat, nur eine Zeile tiefer.
     */
    const seite = checkDetailInhalt({ ...BASIS, offen: true });

    // Keine Kachel: eine Zahl behauptet, gezaehlt worden zu sein.
    expect(elementeVomTyp(seite, Kachel)).toHaveLength(0);
    // Und ein Ersatztext fuer ALLE fuenf Tabellen, der nichts behauptet.
    expect(tabellenAus(seite).ersatzLeertext).toMatch(/noch nichts erfasst/);

    /*
     * ⚠️ DIE GEGENPROBE, ohne die der Fall die Seite auch fuer JEDEN Check
     * leerraeumen koennte: ein gewoehnlicher Check behaelt seine Kacheln und
     * bekommt keinen Ersatztext.
     */
    const normal = checkDetailInhalt(gefuellterCheck());
    expect(elementeVomTyp(normal, Kachel).length).toBeGreaterThan(0);
    expect(tabellenAus(normal).ersatzLeertext).toBeFalsy();

    /*
     * ⛔ UND DER NACHBARZUSTAND BLEIBT UNANGETASTET: `unlesbar` behaelt seine
     * Kacheln — dort WURDE gezaehlt, der Wert ist nur nicht mehr lesbar. Ohne
     * diese Zeile raeumte eine spaetere „Vereinheitlichung" einen fremden
     * Anzeigezustand mit weg.
     */
    const unlesbar = checkDetailInhalt({ ...BASIS, unlesbar: true });
    expect(elementeVomTyp(unlesbar, Kachel).length).toBeGreaterThan(0);
    expect(tabellenAus(unlesbar).ersatzLeertext).toMatch(/nicht lesbar/);
  });

  /**
   * DRK-196 — DIE VOLLZAEHLIGKEIT, einmal am Stueck statt Runde um Runde.
   *
   * ⚠️ DIESER FALL IST AUS EINEM EIGENEN DURCHGANG ENTSTANDEN, nicht aus einem
   * Review: vier Runden lang hat jeder Fix den naechsten Ort freigelegt, an dem
   * „abgeschlossen" stillschweigend vorausgesetzt war — Detailseite,
   * Uebersichtszeile, Zeitraum, Sortierung, Teildaten. Der Seitenkopf war der
   * letzte: dort stand woertlich „Abgeschlossen —" fuer einen laufenden Check.
   * Ein Wort, das das Gegenteil des Zustands behauptet, daneben ein Strich, der
   * wie ein vergessener Wert aussieht.
   */
  it("nennt im Kopf den Beginn, solange der Check laeuft", () => {
    const kopfText = (check: CheckDetail) =>
      textVon(
        elementeVomTyp(checkDetailInhalt(check), SeitenKopf)[0].props.beschreibung as ReactNode,
      );

    /*
     * ⚠️ `completedAt: null` GEHOERT DAZU, und das ist zum zweiten Mal dieselbe
     * Lehre: eine Vorrichtung muss einen ERREICHBAREN Zustand herstellen. Ein
     * `offen: true` neben einem gesetzten Abschlusszeitpunkt gibt es im
     * Lesepfad nicht — dort ist `offen` genau `completedAt === null`. Der Kopf
     * verzweigt deshalb am Zeitpunkt selbst: was nicht da ist, kann er nicht
     * drucken.
     */
    const laufend = kopfText({ ...BASIS, offen: true, completedAt: null });
    expect(laufend).toMatch(/läuft noch/);
    expect(laufend, "„Abgeschlossen“ ist das Gegenteil des Zustands").not.toMatch(/Abgeschlossen/);
    expect(laufend, "der Beginn steht da, und zwar als Zeitpunkt").toMatch(/Begonnen/);

    // Die Gegenprobe: ein fertiger Check nennt weiterhin seinen Abschluss.
    const fertig = kopfText(BASIS);
    expect(fertig).toMatch(/Abgeschlossen/);
    expect(fertig).not.toMatch(/läuft noch/);
  });

  it("nennt einen laufenden Check MIT Daten einen Zwischenstand", () => {
    /**
     * DRK-196, Codex-Review zu PR #210 (P2) — und dieser Fall ist die Folge des
     * VORIGEN Fixes. Seit `offen` am Abschlusszeitpunkt haengt (statt am
     * Ergebnis), gibt es eine Zeile, die beides ist: nicht abgeschlossen UND
     * mit lesbarem Inhalt. Das Schema koppelt die beiden Spalten nicht.
     *
     * ⛔ FUER DIE LOG DIE SEITE IN BEIDE RICHTUNGEN: sie meldete „es wurde noch
     * kein Ergebnis erfasst" und rendere die erfassten Zeilen unmittelbar
     * darunter. Ein Widerspruch im selben Bild, zum dritten Mal in diesem
     * Vorgang — und jedes Mal, weil ein Zustand eingefuehrt und nicht ueberall
     * durchgezogen wurde.
     */
    const mitStand = { ...gefuellterCheck(), offen: true, hatZwischenstand: true };
    const seite = checkDetailInhalt(mitStand);

    const alerts = elementeVomTyp(seite, Alert);
    expect(alerts).toHaveLength(1);
    expect(String(alerts[0].props.title)).toMatch(/Zwischenstand/);
    // ⛔ UND ER BEHAUPTET NICHT MEHR, es sei nichts erfasst worden.
    expect(String(alerts[0].props.title)).not.toMatch(/kein Ergebnis erfasst/);

    /*
     * ⚠️ WAS DA IST, BLEIBT SICHTBAR: die Kacheln stehen. Sie wegzunehmen hiesse,
     * erfasste Arbeit zu verbergen — das Gegenteil des Befunds.
     */
    expect(elementeVomTyp(seite, Kachel).length).toBeGreaterThan(0);

    /*
     * ⛔ UND DIE LEEREN ABSCHNITTE BLEIBEN TROTZDEM VORLAEUFIG. Hier stand bis
     * zur naechsten Reviewrunde `toBeFalsy()` — also: sobald IRGENDEINE Liste
     * etwas traegt, bekommen die uebrigen wieder ihre Tatsachenbehauptung
     * („Keine Geräte in diesem Check"). Das widersprach der Meldung darueber,
     * die gerade sagt, was fehle sei nicht gesagt.
     *
     * Ein Leertext rendert NUR auf einer leeren Tabelle — ihn immer zu setzen
     * ist deshalb genau die abschnittsweise Antwort: volle Tabellen zeigen ihre
     * Zeilen, leere sagen „noch nichts". Der Satz dahinter gilt der ganzen
     * Seite: fuer einen laufenden Check ist jeder Wert vorlaeufig und jede
     * Leere ein „noch nicht", nie ein „keins".
     */
    expect(tabellenAus(seite).ersatzLeertext).toMatch(/noch nichts erfasst/);

    /*
     * ⚠️ DIE GEGENPROBE: ohne Zwischenstand bleibt es beim anderen Satz, und
     * Kacheln wie Tabellen werden geraeumt. Ohne sie waere der Fall auch ueber
     * einer Seite gruen, die den Unterschied gar nicht macht.
     */
    const ohneStand = checkDetailInhalt({ ...BASIS, offen: true });
    expect(String(elementeVomTyp(ohneStand, Alert)[0].props.title))
      .toMatch(/kein Ergebnis erfasst/);
    expect(elementeVomTyp(ohneStand, Kachel)).toHaveLength(0);
  });

  it("haelt laufend, unlesbar und Altformat auseinander — drei Ursachen, drei Texte", () => {
    /**
     * DRK-196, und das ist der eigentliche Posten des Vorgangs: beim Nachbau von
     * Zustand 27 war die naheliegende Definition „jeder Lesefehler mit leerem
     * Wert" — die haette `ergebnis IS NULL` eingezogen und JEDEM laufenden Check
     * „Ergebnis unlesbar" angezeigt. Aus einer Luege waeren zwei geworden.
     */
    const text = (eigenschaften: Partial<typeof BASIS>) =>
      String(elementeVomTyp(checkDetailInhalt({ ...BASIS, ...eigenschaften }), Alert)[0]
        ?.props.title ?? "");

    const laufend = text({ offen: true });
    const unlesbar = text({ unlesbar: true });

    // Kein Text erklaert den anderen, und keiner nennt die fremde Ursache.
    expect(laufend).not.toMatch(/unlesbar|beschädigt/i);
    expect(unlesbar).not.toMatch(/läuft noch/i);
    expect(laufend).not.toBe(unlesbar);

    // ⚠️ DIE TONART TRENNT SIE EBENFALLS, und das ist die Haelfte, die eine
    // reine Textpruefung durchliesse: derselbe Satz in Warnfarbe waere wieder
    // ein Befund. Ein laufender Check ist keiner.
    const ton = (eigenschaften: Partial<typeof BASIS>) =>
      elementeVomTyp(checkDetailInhalt({ ...BASIS, ...eigenschaften }), Alert)[0]?.props.type;
    expect(ton({ offen: true })).toBe("info");
    expect(ton({ unlesbar: true })).toBe("warning");
  });

  it("nimmt dem Altformat-Satz die Vollstaendigkeit, solange der Check laeuft", () => {
    /**
     * DRK-196, Codex-Review zu PR #210 (P2). Ein importierter Altcheck kann
     * laufen: `altFormat` kommt aus dem Ergebnisformat, `offen` aus
     * `completedAt IS NULL` — unabhaengige Spalten, beide Meldungen rendern.
     * Der Altformat-Satz endete auf „die Summen unten sind vollstaendig", die
     * Meldung darunter erklaerte dieselben Zahlen fuer vorlaeufig. Zwei
     * Meldungen, ein Widerspruch, im selben Bild.
     *
     * ⚠️ DER ERSATZ SAGT WENIGER, NICHT DAS GEGENTEIL. „Vorlaeufig" steht
     * schon darunter; hier gehoert es nicht ein zweites Mal hin.
     */
    const altUndOffen = { ...BASIS, altFormat: true, offen: true,
      summe: { ...BASIS.summe, altFormat: true, positionen: 4 }, hatZwischenstand: true };
    const meldungen = elementeVomTyp(checkDetailInhalt(altUndOffen), Alert)
      .map((a) => String(a.props.title));

    expect(meldungen).toHaveLength(2);
    expect(meldungen[0]).toMatch(/alten Format/);
    expect(meldungen[0]).not.toMatch(/vollständig/);
    expect(meldungen[1]).toMatch(/l\u00e4uft noch/);

    /*
     * GEGENPROBE: fuer den ABGESCHLOSSENEN Altcheck bleibt die Zusage stehen.
     * Sie ist der eigentliche Inhalt der Meldung — sie sagt, dass das Fehlende
     * NUR die Einzelpositionen sind. Ohne diese Haelfte waere der Fall auch
     * ueber einer Seite gruen, die den Satz ganz gestrichen hat.
     */
    const nurAlt = checkDetailInhalt({ ...BASIS, altFormat: true,
      summe: { ...BASIS.summe, altFormat: true } });
    expect(String(elementeVomTyp(nurAlt, Alert)[0].props.title)).toMatch(/vollständig/);
  });

  it("laesst bei laufend UND unlesbar den kaputten Wert erklaeren, nicht die Uhr", () => {
    /**
     * DRK-196, Codex-Review zu PR #210 (P2). Der erste Wurf hielt die beiden
     * Zustaende fuer unvereinbar und fragte `offen` zuerst ab. Sie sind es
     * nicht: `unlesbar` heisst „ein Rohwert steht da und ist kaputt"
     * (`checkErgebnis.ts`, `unlesbar()`), `offen` heisst `completedAt IS NULL`
     * — und das Schema koppelt die beiden Spalten nicht. Ein laufender Check
     * mit beschaedigtem Zwischenstand traegt beide Merkmale.
     *
     * ⛔ WAS DIE LEERE ERKLAERT, GEWINNT. Dass ein Check laeuft, macht keine
     * Liste leer — ein lesbarer Zwischenstand stuende da. Dass sein Ergebnis
     * kaputt ist, macht sie leer. Mit der alten Reihenfolge stand unter einer
     * Meldung „beschaedigtes Ergebnis" in jeder Tabelle „noch nichts erfasst".
     */
    const beides = checkDetailInhalt({ ...BASIS, offen: true, unlesbar: true });

    expect(tabellenAus(beides).ersatzLeertext).toMatch(/nicht lesbar/);
    expect(tabellenAus(beides).ersatzLeertext).not.toMatch(/noch nichts erfasst/);

    /*
     * ⚠️ BEIDE MELDUNGEN STEHEN WEITER DA — es sind zwei Tatsachen, nicht zwei
     * Kandidaten fuer eine. Nur die zweite tritt zurueck: sie darf die Leere
     * nicht ein zweites Mal und mit dem falschen Grund erklaeren.
     */
    const meldungen = elementeVomTyp(beides, Alert).map((a) => String(a.props.title));
    expect(meldungen).toHaveLength(2);
    expect(meldungen[0]).toMatch(/^Ergebnis unlesbar/);
    expect(meldungen[1]).toMatch(/läuft noch/);
    expect(meldungen[1]).not.toMatch(/kein Ergebnis erfasst/);

    /*
     * GEGENPROBE, sonst waere der Fall auch ueber einer Seite gruen, die
     * `offen` gar nicht mehr kennt: ohne `unlesbar` bleibt der laufende Check
     * bei seinem eigenen Text.
     */
    const nurLaufend = checkDetailInhalt({ ...BASIS, offen: true });
    expect(tabellenAus(nurLaufend).ersatzLeertext).toMatch(/noch nichts erfasst/);
    expect(String(elementeVomTyp(nurLaufend, Alert)[0].props.title))
      .toMatch(/kein Ergebnis erfasst/);
  });

  it("haelt Altformat und unlesbar auseinander — je eine Meldung, nie beide", () => {
    // Zwei Ursachen, zwei Texte. Sie schliessen einander aus (V1 kann nicht
    // unlesbar sein), und keiner der beiden erklaert den anderen: „alt" heisst
    // lesbar-aber-knapp, „unlesbar" heisst kaputt.
    const altText = String(
      elementeVomTyp(
        checkDetailInhalt({ ...BASIS, altFormat: true, summe: { ...BASIS.summe, altFormat: true } }),
        Alert,
      )[0].props.title,
    );
    const unlesbarText = String(
      elementeVomTyp(checkDetailInhalt({ ...BASIS, unlesbar: true }), Alert)[0].props.title,
    );

    expect(altText).not.toBe(unlesbarText);
    expect(altText).not.toMatch(/unlesbar/i);
    expect(unlesbarText).not.toMatch(/alten Format/i);
  });

  it("bereitet die gegen heute bewerteten Verfallszeilen serverseitig vor", () => {
    const check: CheckDetail = {
      ...BASIS,
      verfall: [{
        artikelId: "a1", artikelName: "Verband", verfall: "2026-06",
        ampel: "rot", abgelaufen: true, text: "abgelaufen",
      }],
    };

    expect(tabellenAus(checkDetailInhalt(check)).verfallZeilen).toEqual([{
      id: "a1",
      artikel: "Verband",
      verfallText: "2026-06",
      statusChip: { ton: "rot", zeichen: null, text: "abgelaufen" },
    }]);
  });

  it("verriegelt die directive-freie RSC-Seite gegen direkte antd-Table-Importe", () => {
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/checks/[id]/page.tsx",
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
    expect(quelle).not.toMatch(/@ant-design\/icons|Table\.Column|Card\.Meta/);
    expect(quelle).toMatch(/params:\s*Promise<\{ id: string \}>/);
    expect(quelle).toMatch(/checkDetail\(getDb\(\), id, new Date\(\)\)/);
    expect(quelle).toMatch(/if \(!check\) notFound\(\)/);
  });

  it("prüft die Admin-Berechtigung vor dem ersten Datenbankzugriff", () => {
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/checks/[id]/page.tsx",
      "utf8",
    );

    expect(quelle.indexOf("await requireLagerbuchAdmin()"))
      .toBeLessThan(quelle.indexOf("checkDetail(getDb()"));
  });

  it("reicht keine rohen Datumswerte oder Domänenzeilen durch", () => {
    const props = tabellenAus(checkDetailInhalt(gefuellterCheck()));

    expect(istRekursivJsonSicher(props)).toBe(true);
    expect(JSON.parse(JSON.stringify(props))).toEqual(props);
    expect(props.abgleichZeilen[0]).not.toHaveProperty("artikelId");
    expect(props.nachfuellZeilen[0]).not.toHaveProperty("artikelId");
    expect(props.geraeteZeilen[0]).not.toHaveProperty("geraetId");
    expect(props.flaschenZeilen[0]).not.toHaveProperty("flascheId");
    expect(props.verfallZeilen[0]).not.toHaveProperty("ampel");
  });
});
