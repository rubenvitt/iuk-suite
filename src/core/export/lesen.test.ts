import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lesEinMappe, MAPPEN_GRENZEN, MappeZuGross } from "./lesen";
import { packeZip } from "./test-mappe";

/**
 * PRAEPARIERTE MAPPEN (IDA-507): wenige Kilobyte, die ohne die Grenzen in `lesen.ts` den Prozess der ganzen Suite
 * anhalten oder abbrechen. Was der Leser an ueblichen Mappen koennen muss, prueft `radio/_lib/csv/mappe.test.ts`.
 *
 * ⛔ DIE ZEITGRENZE IST TEIL DER ZUSICHERUNG: ein quadratischer Ausdruck lieferte am Ende dieselbe Ausnahme. Sie
 * unterscheidet Bruchteile einer Sekunde von Minuten, nicht schnell von etwas langsamer.
 */
const HOECHSTENS_MS = 5_000;

let start = 0;
beforeEach(() => { start = performance.now(); });
afterEach(() => { expect(performance.now() - start, "das Einlesen haengt").toBeLessThan(HOECHSTENS_MS); });

const TYP = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function mappe(blatt: string, zusatz: { texte?: string; stile?: string } = {}): Uint8Array {
  return packeZip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":
      `<Relationships><Relationship Id="rId1" Type="${TYP}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${TYP}/sharedStrings" Target="sharedStrings.xml"/>` +
      `<Relationship Id="rId3" Type="${TYP}/styles" Target="styles.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${blatt}</sheetData></worksheet>`,
    "xl/sharedStrings.xml": zusatz.texte ?? "<sst/>",
    "xl/styles.xml": zusatz.stile ?? "<styleSheet/>",
  });
}

const zelle = (bezug: string, wert = "1") => `<c r="${bezug}"><v>${wert}</v></c>`;
const zeile = (...zellen: string[]) => `<row>${zellen.join("")}</row>`;

describe("Zellbezug und Spalten", () => {
  it.each(["ZZZZZZZZ1", "A".repeat(100_000) + "1", "1", "A", "A-1", "ABCD1"])("%.12s ist kein Bezug, die Mappe unlesbar", (bezug) => {
    expect(() => lesEinMappe(mappe(zeile(zelle(bezug))))).toThrow("ungueltiger Zellbezug");
  });

  it("ein Wert hinter der letzten Spalte ist eine Meldung, eine leere Zelle dort nicht", () => {
    expect(lesEinMappe(mappe(zeile(zelle("IV1"))))?.spalten).toHaveLength(256);
    expect(() => lesEinMappe(mappe(zeile(zelle("IW1"))))).toThrow(new MappeZuGross("Die Excel-Datei hat mehr als 256 Spalten."));
    // Eine ganze formatierte Zeile: Excel schreibt leere Zellen bis XFD.
    expect(lesEinMappe(mappe(zeile(zelle("A1"), '<c r="XFD1" s="1"/>')))?.spalten).toEqual(["1"]);
  });
});

describe("Menge", () => {
  it("zu viele Zeilen mit Inhalt; leere zaehlen nicht", () => {
    const voll = zeile(zelle("A1")).repeat(MAPPEN_GRENZEN.zeilen + 1);
    expect(lesEinMappe(mappe("<row/>".repeat(100_000) + voll))?.zeilen).toHaveLength(MAPPEN_GRENZEN.zeilen);
    expect(() => lesEinMappe(mappe(voll + zeile(zelle("A1"))))).toThrow(new MappeZuGross("Die Excel-Datei hat mehr als 20.000 Zeilen."));
  });

  it("zu viele Zellen, auch wenn nur die Luecken davor aufgefuellt werden", () => {
    expect(() => lesEinMappe(mappe(zeile(zelle("IV1")).repeat(5_000)))).toThrow(new MappeZuGross("Die Excel-Datei hat mehr als 1.000.000 Zellen."));
  });

  it("eine Zelle, die laenger ist, als Excel sie fasst", () => {
    expect(lesEinMappe(mappe(zeile(`<c t="str"><v>${"x".repeat(32_767)}</v></c>`)))?.spalten[0]).toHaveLength(32_767);
    expect(() => lesEinMappe(mappe(zeile(`<c t="str"><v>${"x".repeat(32_768)}</v></c>`)))).toThrow(
      new MappeZuGross("Die Excel-Datei hat mehr als 32.767 Zeichen in einer Zelle."),
    );
  });

  it("Millionen Entitaeten in einer Zelle werden nicht erst aufgeloest", () => {
    const texte = `<sst><si><t>${"&#38;".repeat(4_000_000)}</t></si></sst>`;
    expect(() => lesEinMappe(mappe(zeile(zelle("A1")), { texte }))).toThrow("Zeichen in einer Zelle");
    // Voll maskiert, aber so lang, wie Excel es zulaesst.
    const maskiert = `<sst><si><t>${"&quot;".repeat(32_767)}</t></si></sst>`;
    expect(lesEinMappe(mappe(zeile('<c t="s"><v>0</v></c>'), { texte: maskiert }))?.spalten[0]).toHaveLength(32_767);
  });

  it("eine grosse gemeinsame Zeichenkette in vielen Zellen", () => {
    const texte = `<sst><si><t>${"x".repeat(30_000)}</t></si></sst>`;
    const bytes = mappe(zeile('<c t="s"><v>0</v></c>').repeat(20_000), { texte });
    expect(bytes.byteLength).toBeLessThan(5_000);
    expect(() => lesEinMappe(bytes)).toThrow(new MappeZuGross("Die Excel-Datei hat mehr als 10.000.000 Zeichen Text."));
  });

  it("zu viele gemeinsame Zeichenketten", () => {
    const texte = `<sst>${"<si/>".repeat(1_000_000)}</sst>`;
    expect(() => lesEinMappe(mappe(zeile(zelle("A1")), { texte }))).toThrow(new MappeZuGross("Die Excel-Datei hat mehr als 500.000 verschiedene Texte."));
  });

  it("zu viele Zellstile und Zahlenformate", () => {
    const stile = `<styleSheet><cellXfs>${"<xf/>".repeat(1_000_000)}</cellXfs></styleSheet>`;
    expect(() => lesEinMappe(mappe(zeile(zelle("A1")), { stile }))).toThrow("mehr als 65.536 Zellformate");
    const formate = Array.from({ length: 70_000 }, (_, i) => `<numFmt numFmtId="${i}" formatCode="0"/>`).join("");
    expect(() => lesEinMappe(mappe(zeile(zelle("A1")), { stile: `<styleSheet>${formate}</styleSheet>` }))).toThrow("mehr als 65.536 Zahlenformate");
  });

  it("ein langes Zahlenformat an vielen Zellstilen", () => {
    const stile = `<styleSheet><numFmt numFmtId="164" formatCode="${"[".repeat(1_000_000)}"/><cellXfs>${'<xf numFmtId="164"/>'.repeat(60_000)}</cellXfs></styleSheet>`;
    expect(lesEinMappe(mappe(zeile(zelle("A1")), { stile }))?.spalten).toEqual(["1"]);
  });

  it("alle Teile zusammen teilen sich ein Budget", () => {
    // Jeder Teil fuer sich bliebe darunter.
    const fuellung = " ".repeat(MAPPEN_GRENZEN.entpackt / 2);
    expect(lesEinMappe(mappe(zeile(zelle("A1")) + fuellung))?.spalten).toEqual(["1"]);
    expect(() => lesEinMappe(mappe(zeile(zelle("A1")) + fuellung, { texte: `<sst>${fuellung}</sst>` }))).toThrow(
      new MappeZuGross("Die Excel-Datei ist entpackt zu groß."),
    );
  });
});

describe("fehlende schliessende Tags", () => {
  const N = 1_000_000;
  it.each([
    ["row", mappe("<row>".repeat(N))],
    ["c", mappe(`<row>${"<c>".repeat(N)}</row>`)],
    ["v", mappe(`<row><c>${"<v>".repeat(N)}</c></row>`)],
    ["is", mappe(`<row><c t="inlineStr">${"<is>".repeat(N)}</c></row>`)],
    ["t", mappe(`<row><c t="inlineStr"><is>${"<t>".repeat(N)}</is></c></row>`)],
    ["si", mappe("", { texte: `<sst>${"<si>".repeat(N)}</sst>` })],
    ["rPh", mappe("", { texte: `<sst><si>${"<rPh>".repeat(N)}</si></sst>` })],
  ])("<%s>: die Mappe ist unlesbar", (name, bytes) => {
    expect(() => lesEinMappe(bytes)).toThrow(`</${name}> fehlt`);
  });

  it("offene Klammern und offene Zellstile", () => {
    expect(() => lesEinMappe(mappe("<row".repeat(N)))).not.toThrow(MappeZuGross);
    expect(() => lesEinMappe(packeZip({ "xl/workbook.xml": "<sheet ".repeat(N) }))).toThrow("Tag ohne Ende");
    const stile = `<styleSheet>${"<cellXfs>".repeat(N)}</styleSheet>`;
    expect(lesEinMappe(mappe(zeile(zelle("A1")), { stile }))?.spalten).toEqual(["1"]);
  });
});
