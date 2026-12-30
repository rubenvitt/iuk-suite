import { inflateRawSync } from "node:zlib";

/**
 * DER LESEWEG FUER EXCEL-MAPPEN (`.xlsx`) — das Gegenstueck zu `server.ts`, serverseitig.
 *
 * Herkunft: der Import der Funkgeraete (`radio/_lib/csv/mappe.ts`, DRK-389); seit IDA-281 liest
 * auch das Helferverzeichnis Mappen (`helfer/_lib/datei/lesen.ts`) und der Leser steht deshalb hier.
 *
 * ⛔ KEINE NEUE ABHAENGIGKEIT. `read-excel-file` waere das Gegenstueck zu `write-excel-file`;
 * eine neue Abhaengigkeit ist aber eine Entscheidung, keine Nebenwirkung. Der Leser kennt genau
 * das, was eine Liste braucht: das ERSTE Blatt, Text, Zahlen, Wahrheitswerte und Datumszellen.
 *
 * ⚠️ DIESE DATEI GEHOERT IN KEIN CLIENT-BUNDLE: `node:zlib` entpackt die Mappe. Wie `server.ts`
 * wird sie deshalb nie ueber `index.ts` re-exportiert (Falle 19, `CLAUDE.md`).
 */

/** Die ersten vier Bytes jedes ZIP-Archivs (`PK\x03\x04`) — und damit jeder `.xlsx`. */
const ZIP_KOPF = [0x50, 0x4b, 0x03, 0x04] as const;

/**
 * Ist das eine Mappe? Entschieden am Inhalt, nicht an Dateiname oder Medientyp.
 *
 * ⚠️ DIE ENDUNG TRUEGE: Browser melden fuer `.csv` je nach System `text/csv`,
 * `application/vnd.ms-excel` oder gar nichts, und wer eine Mappe umbenennt, aendert die Bytes
 * nicht. Eine Textdatei beginnt nie mit diesen vier Bytes — `P`, `K` und zwei Steuerzeichen.
 */
export function istMappe(bytes: Uint8Array): boolean {
  return ZIP_KOPF.every((wert, i) => bytes[i] === wert);
}

/** Eine eingelesene Mappe in der Form des CSV-Lesers. */
export type EingeleseneMappe = { spalten: string[]; zeilen: string[][] };

/**
 * GRENZEN GEGEN PRAEPARIERTE MAPPEN (IDA-507). Gelesen wird synchron im einen Node-Prozess der Suite, und ein
 * Speicherabbruch in V8 ist keine Ausnahme, die ein `catch` faengt. Deshalb zaehlt der Leser mit, waehrend er liest.
 *
 * ⛔ EINE SPALTENGRENZE ALLEIN REICHT NICHT: jede Zelle darf auf dieselbe gemeinsame Zeichenkette zeigen. Die Groesse
 * des Ergebnisses begrenzen erst `zellen` und `zeichen`.
 */
export const MAPPEN_GRENZEN = {
  /** Alle gelesenen Teile einer Mappe zusammen, entpackt. */
  entpackt: 24 * 1024 * 1024,
  /** Zeilen mit Inhalt, die Kopfzeile zaehlt nicht mit. */
  zeilen: 20_000,
  spalten: 256,
  /** Zellen im Ergebnis samt aufgefuellter Luecken. */
  zellen: 1_000_000,
  /** Mehr fasst eine Zelle in Excel nicht. */
  zeichenJeZelle: 32_767,
  /** Alle Zellen im Ergebnis zusammen. */
  zeichen: 10_000_000,
  geteilteTexte: 500_000,
  /** Excel erlaubt 65.490 Zellstile; dieselbe Grenze gilt fuer eigene Zahlformate. */
  stile: 65_536,
  beziehungen: 10_000,
} as const;

/** Dateigroesse eines Uploads, den dieser Leser bekommt; die Routen pruefen sie vor dem Virenscan. */
export const IMPORT_HOECHSTENS_BYTES = 5 * 1024 * 1024;
export const IMPORT_ZU_GROSS = "Die Datei ist größer als 5 MB.";

/** Die Mappe ist lesbar, sprengt aber eine Grenze; `message` ist der Satz fuer die Oberflaeche. */
export class MappeZuGross extends Error {}

function hoechstens(wert: number, grenze: number, was: string): void {
  if (wert > grenze) throw new MappeZuGross(`Die Excel-Datei hat mehr als ${grenze.toLocaleString("de-DE")} ${was}.`);
}

type Eintrag = { verfahren: number; ab: number; gepackt: number };

/**
 * Liest das zentrale Verzeichnis am Dateiende — wie `core/export/test-mappe.ts`, und aus
 * demselben Grund: `write-excel-file` schreibt stroemend und laesst die Groessen im LOKALEN
 * Kopf auf 0. Nur das zentrale Verzeichnis fuehrt sie immer.
 */
function verzeichnis(bytes: Uint8Array): Map<string, Eintrag> {
  const sicht = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let ende = bytes.byteLength - 22;
  // Dahinter steht hoechstens noch ein Kommentar von 65.535 Bytes.
  const fruehestens = Math.max(0, ende - 0xffff);
  while (ende >= fruehestens && sicht.getUint32(ende, true) !== 0x06054b50) ende -= 1;
  if (ende < fruehestens) throw new Error("kein zentrales Verzeichnis");

  const anzahl = sicht.getUint16(ende + 10, true);
  let stelle = sicht.getUint32(ende + 16, true);
  const eintraege = new Map<string, Eintrag>();
  for (let n = 0; n < anzahl; n += 1) {
    if (sicht.getUint32(stelle, true) !== 0x02014b50) throw new Error("Verzeichniseintrag kaputt");
    const verfahren = sicht.getUint16(stelle + 10, true);
    const gepackt = sicht.getUint32(stelle + 20, true);
    const namensLaenge = sicht.getUint16(stelle + 28, true);
    const zusatzLaenge = sicht.getUint16(stelle + 30, true);
    const kommentarLaenge = sicht.getUint16(stelle + 32, true);
    const lokal = sicht.getUint32(stelle + 42, true);
    // ZIP64 kennzeichnet sich durch 0xFFFFFFFF; eine Liste kommt nie in die Naehe.
    if (gepackt === 0xffffffff || lokal === 0xffffffff) throw new Error("ZIP64 wird nicht gelesen");
    if (sicht.getUint32(lokal, true) !== 0x04034b50) throw new Error("lokaler Kopf kaputt");

    const name = new TextDecoder().decode(bytes.subarray(stelle + 46, stelle + 46 + namensLaenge));
    const ab = lokal + 30 + sicht.getUint16(lokal + 26, true) + sicht.getUint16(lokal + 28, true);
    eintraege.set(name.replace(/^\//, ""), { verfahren, ab, gepackt });
    stelle += 46 + namensLaenge + zusatzLaenge + kommentarLaenge;
  }
  return eintraege;
}

/** Liest Eintraege als Text (`undefined`, wenn es einen nicht gibt); alle zusammen teilen sich EIN Budget. */
function eintragLeser(bytes: Uint8Array): (pfad: string) => string | undefined {
  const eintraege = verzeichnis(bytes);
  let rest: number = MAPPEN_GRENZEN.entpackt;
  const zuGross = () => new MappeZuGross("Die Excel-Datei ist entpackt zu groß.");
  return (pfad) => {
    const eintrag = eintraege.get(pfad);
    if (eintrag === undefined) return undefined;
    if (eintrag.verfahren !== 0 && eintrag.verfahren !== 8) {
      throw new Error(`Packverfahren ${eintrag.verfahren} wird nicht gelesen`);
    }
    let roh = bytes.subarray(eintrag.ab, eintrag.ab + eintrag.gepackt);
    if (eintrag.verfahren === 8) {
      try {
        roh = inflateRawSync(roh, { maxOutputLength: Math.max(1, rest) });
      } catch (fehler) {
        throw (fehler as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE" ? zuGross() : fehler;
      }
    }
    if (roh.byteLength > rest) throw zuGross();
    rest -= roh.byteLength;
    return new TextDecoder().decode(roh);
  };
}

/**
 * Geht die Tags eines Teils der Reihe nach durch, vorwaerts und ohne Ruecksprung.
 *
 * ⛔ KEIN MUSTER WIE `<row>([\s\S]*?)</row>` UEBER DEN GANZEN TEXT (IDA-507): fehlt das schliessende Tag, sucht der
 * Ausdruck es ab JEDEM oeffnenden bis zum Ende, und wenige Kilobyte gepackt halten den Prozess minutenlang fest. Hier
 * wird jedes Zeichen hoechstens einmal gelesen; ein fehlendes schliessendes Tag ist ein Fehler.
 */
class TagLeser {
  /** Name ohne Namensraumpraefix. */
  name = "";
  schliesst = false;
  /** `<c/>` */
  leer = false;
  attribute = "";
  /** Stelle des `<`. */
  von = 0;
  /** Stelle hinter dem `>`. */
  bis = 0;

  constructor(readonly xml: string) {}

  weiter(): boolean {
    for (;;) {
      this.von = this.xml.indexOf("<", this.bis);
      if (this.von < 0) return false;
      const zweites = this.xml[this.von + 1];
      if (zweites === "!" || zweites === "?") {
        const ende = this.xml.startsWith("<!--", this.von) ? "-->" : this.xml.startsWith("<![CDATA[", this.von) ? "]]>" : ">";
        this.bis = this.hinter(ende, this.von + 2);
        continue;
      }
      this.bis = this.hinter(">", this.von + 1);
      this.schliesst = zweites === "/";
      this.leer = !this.schliesst && this.xml[this.bis - 2] === "/";
      const ab = this.von + (this.schliesst ? 2 : 1);
      const ende = this.bis - (this.leer ? 2 : 1);
      let n = ab;
      while (n < ende && this.xml.charCodeAt(n) > 32) n += 1;
      const name = this.xml.slice(ab, n);
      this.name = name.slice(name.indexOf(":") + 1);
      this.attribute = this.xml.slice(n, ende);
      return true;
    }
  }

  /** Steht der Leser auf dem oeffnenden Tag `<name>`? */
  oeffnet(name: string): boolean {
    return !this.schliesst && this.name === name;
  }

  /** Das naechste Tag innerhalb von `<name>`; `false` am schliessenden Tag. Wirft, wenn es fehlt. */
  weiterBis(name: string): boolean {
    if (!this.weiter()) throw new Error(`</${name}> fehlt`);
    return !(this.schliesst && this.name === name);
  }

  /** Der rohe Text bis zum schliessenden Tag des gerade geoeffneten Elements. */
  rumpf(): string {
    if (this.leer) return "";
    const name = this.name;
    const ab = this.bis;
    while (this.weiterBis(name));
    return this.xml.slice(ab, this.von);
  }

  private hinter(zeichen: string, ab: number): number {
    const stelle = this.xml.indexOf(zeichen, ab);
    if (stelle < 0) throw new Error("Tag ohne Ende");
    return stelle + zeichen.length;
  }
}

/**
 * Ein Attribut eines Starttags. `name` darf ein Praefix tragen (`r:id`); Generatoren
 * schreiben Attribute mit einfachen wie doppelten Anfuehrungszeichen.
 */
const ATTRIBUT_MUSTER = new Map<string, RegExp>();

function attribut(attribute: string, name: string): string | undefined {
  // Je Name EIN Muster: eine Mappe mit zehntausend Zeilen fragt je Zelle drei Attribute ab.
  let muster = ATTRIBUT_MUSTER.get(name);
  if (muster === undefined) {
    muster = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
    ATTRIBUT_MUSTER.set(name, muster);
  }
  const treffer = muster.exec(attribute);
  return treffer === null ? undefined : entschaerfe(treffer[1] ?? treffer[2] ?? "");
}

/**
 * XML-Entitaeten und die OOXML-Maskierung `_xHHHH_` aufloesen.
 *
 * ⚠️ `_xHHHH_` IST KEIN XML, SONDERN EXCEL: Steuerzeichen, die XML nicht tragen kann, schreibt
 * Excel so (`_x000D_` fuer CR). Ohne die Aufloesung stuende der Maskentext im Feld.
 */
function entschaerfe(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dez: string) => String.fromCodePoint(Number(dez)))
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")
    .replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

const IN_EINER_ZELLE = "Zeichen in einer Zelle";

/**
 * `entschaerfe` fuer Zelltext. Die Laenge steht VOR dem Aufloesen fest: Millionen Entitaeten in einer Zelle kosteten
 * sonst fast ein Gigabyte. Zehn Zeichen je Zeichen reichen fuer jede Maskierung, die Excel schreibt.
 */
function zellenText(roh: string): string {
  if (roh.length > MAPPEN_GRENZEN.zeichenJeZelle * 10) hoechstens(roh.length, MAPPEN_GRENZEN.zeichenJeZelle, IN_EINER_ZELLE);
  return entschaerfe(roh);
}

/**
 * Der Text des gerade geoeffneten Zeichenkettenelements (`<si>` oder `<is>`): alle `<t>` hintereinander.
 *
 * ⛔ `<rPh>` FAELLT HERAUS — es traegt die phonetische Lesung japanischer Zellen und
 * enthaelt selbst `<t>`-Elemente. Mitgelesen stuende die Lesung verdoppelt im Wert.
 */
function zeichenkettenText(leser: TagLeser): string {
  if (leser.leer) return "";
  const huelle = leser.name;
  let text = "";
  while (leser.weiterBis(huelle)) {
    if (leser.schliesst) continue;
    if (leser.name === "rPh") leser.rumpf();
    else if (leser.name === "t") {
      text += zellenText(leser.rumpf());
      hoechstens(text.length, MAPPEN_GRENZEN.zeichenJeZelle, IN_EINER_ZELLE);
    }
  }
  return text;
}

/** Die gemeinsamen Zeichenketten in ihrer Reihenfolge; `<si/>` ist eine leere und zaehlt mit. */
function geteilteTexte(xml: string | undefined): string[] {
  const texte: string[] = [];
  const leser = new TagLeser(xml ?? "");
  while (leser.weiter()) {
    if (leser.schliesst || leser.name !== "si") continue;
    hoechstens(texte.length + 1, MAPPEN_GRENZEN.geteilteTexte, "verschiedene Texte");
    texte.push(zeichenkettenText(leser));
  }
  return texte;
}

/** Die Beziehungen einer `.rels`-Datei: Id → { Typ, Ziel }. */
function beziehungen(xml: string | undefined): Map<string, { typ: string; ziel: string }> {
  const ergebnis = new Map<string, { typ: string; ziel: string }>();
  const leser = new TagLeser(xml ?? "");
  while (leser.weiter()) {
    if (leser.schliesst || leser.name !== "Relationship") continue;
    const id = attribut(leser.attribute, "Id");
    const ziel = attribut(leser.attribute, "Target");
    if (id !== undefined && ziel !== undefined) {
      ergebnis.set(id, { typ: attribut(leser.attribute, "Type") ?? "", ziel });
      hoechstens(ergebnis.size, MAPPEN_GRENZEN.beziehungen, "Teile");
    }
  }
  return ergebnis;
}

/** Loest ein Beziehungsziel gegen den Ordner der Quelldatei auf (`worksheets/sheet1.xml`). */
function aufloesen(ordner: string, ziel: string): string {
  const teile = ziel.startsWith("/") ? [] : ordner.split("/").filter(Boolean);
  for (const teil of ziel.split("/")) {
    if (teil === "" || teil === ".") continue;
    if (teil === "..") teile.pop();
    else teile.push(teil);
  }
  return teile.join("/");
}

function ordnerVon(pfad: string): string {
  return pfad.includes("/") ? pfad.slice(0, pfad.lastIndexOf("/")) : "";
}

/**
 * Die eingebauten Zahlformate, die ein DATUM zeigen (ECMA-376 Teil 1, 18.8.30, plus die
 * ostasiatischen 27–36 und 50–58). ⚠️ 18–21 und 45–47 sind reine UHRZEITEN und fehlen
 * absichtlich: eine Uhrzeit ist kein Kalendertag.
 */
const DATUMSFORMATE = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

/**
 * Zeigt ein eigenes Zahlformat ein Datum? Zitierter Text, Klammerteile (`[$-407]`, `[Red]`)
 * und maskierte Zeichen zaehlen nicht; uebrig bleiben die Platzhalter. `d` oder `y` heisst
 * Datum; ein `m` ohne `h`/`s` daneben ist der Monat, nicht die Minute.
 */
function istDatumsformat(code: string): boolean {
  if (code.length > 1000) return false; // Excel erlaubt 255 Zeichen; die Ausdruecke unten sind nicht linear.
  const platzhalter = code
    .replace(/"[^"]*"/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/[\\_*]./g, "")
    .toLowerCase();
  if (/[dy]/.test(platzhalter)) return true;
  return /m/.test(platzhalter) && !/[hs]/.test(platzhalter);
}

/** Fuer jeden Zellstil (`s="N"`): zeigt er ein Datum? */
function datumsstile(xml: string | undefined): boolean[] {
  const eigene = new Map<number, boolean>();
  const stile: boolean[] = [];
  const leser = new TagLeser(xml ?? "");
  let inZellstilen = false;
  while (leser.weiter()) {
    if (leser.name === "cellXfs") inZellstilen = !leser.schliesst && !leser.leer;
    if (leser.schliesst) continue;
    if (leser.name === "numFmt") {
      const id = attribut(leser.attribute, "numFmtId");
      const code = attribut(leser.attribute, "formatCode");
      // Je Format EINMAL entschieden, nicht je Zellstil.
      if (id !== undefined && code !== undefined) eigene.set(Number(id), istDatumsformat(code));
      hoechstens(eigene.size, MAPPEN_GRENZEN.stile, "Zahlenformate");
    } else if (leser.name === "xf" && inZellstilen) {
      const id = Number(attribut(leser.attribute, "numFmtId") ?? "0");
      stile.push(eigene.get(id) ?? DATUMSFORMATE.has(id));
      hoechstens(stile.length, MAPPEN_GRENZEN.stile, "Zellformate");
    }
  }
  return stile;
}

/**
 * Eine Excel-Tageszahl als Kalendertag `YYYY-MM-DD`.
 *
 * ⛔ OHNE ZONE, UND DAS IST RICHTIG: die Tageszahl IST ein Kalendertag, keine Zeitspanne seit
 * einem Zeitpunkt. Gerechnet wird deshalb in UTC, wo kein Tag verrutscht — derselbe Fall wie
 * „ein Kalendertag, der als Mitternacht UTC gespeichert ist" in `CLAUDE.md`, Abschnitt Zeitzone.
 * Ein Uhrzeitanteil wird abgeschnitten, nicht gerundet: 23:59 ist noch derselbe Tag.
 *
 * ⚠️ OHNE DIESE UMRECHNUNG kaeme eine Datumszelle als `46204` beim Import an — und
 * `tagAusWert` (radio) liest eine reine Zahl als MILLISEKUNDEN, das Geraet stuende still auf dem
 * 1. Januar 1970.
 */
function tagAusSeriennummer(zahl: number, basis1904: boolean): string | null {
  if (!Number.isFinite(zahl) || zahl < 1) return null;
  const tage = Math.floor(zahl) + (basis1904 ? 1462 : 0);
  return new Date(Date.UTC(1899, 11, 30) + tage * 86_400_000).toISOString().slice(0, 10);
}

/** `A1` → 0, `B1` → 1, … `AA1` → 26. Excel endet bei `XFD1048576`; ein laengerer Bezug ist keiner. */
function spaltenIndex(bezug: string): number {
  if (!/^[A-Z]{1,3}\d{1,7}$/i.test(bezug)) throw new Error("ungueltiger Zellbezug");
  let n = 0;
  for (const zeichen of bezug.replace(/\d+$/, "").toUpperCase()) n = n * 26 + (zeichen.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Liest das ERSTE Blatt einer Mappe als Kopfzeile plus Rohzeilen.
 *
 * ⛔ DIESELBEN ZUSAGEN WIE `zerlege` IN `radio/_lib/csv/einlesen.ts`, uebersetzt auf Zellen:
 *
 *   - jede Zelle getrimmt (eine Mappe kennt keine Maskierung, jede Zelle ist „unmaskiert");
 *   - eine Zeile ohne einen einzigen Wert faellt weg (`skip_empty_lines`);
 *   - eine kuerzere Zeile ist eine kurze Zeile — Excel schreibt leere Schlusszellen gar nicht,
 *     `zeileZuEingehend` liest die fehlenden als `null` (`relax_column_count`);
 *   - eine LUECKE mitten in der Zeile wird mit `""` gefuellt, denn jede Zelle nennt ihre
 *     Spalte selbst (`r="E2"`). Ohne die Fuellung rutschte alles dahinter nach links.
 *
 * ⛔ ZELLTYPEN: gemeinsame und eingebettete Zeichenketten woertlich; ein Wahrheitswert wird
 * `true`/`false` (beides kennt `normalisiereWahrheitswert`); eine Fehlerzelle (`#NV`) wird
 * leer; eine Zahl mit Datumsformat wird der Kalendertag, jede andere Zahl ihre kuerzeste
 * Dezimalschreibung (`6.0999999999999996` → `6.1`).
 *
 * Eine LEERE Zelle hinter `MAPPEN_GRENZEN.spalten` zaehlt nicht: wer in Excel eine ganze Zeile formatiert, bekommt
 * leere Zellen bis `XFD`. Erst ein Wert dort ist eine zu breite Tabelle.
 *
 * Wirft `MappeZuGross` mit einem Satz fuer die Oberflaeche, wenn eine Grenze reisst, sonst `Error` bei einer kaputten Mappe; der Aufrufer macht daraus die Meldung (`lesEinDatei` in radio,
 * `liesHelferMappe` im Helferverzeichnis).
 */
export function lesEinMappe(bytes: Uint8Array): EingeleseneMappe | null {
  const lies = eintragLeser(bytes);

  // Der Weg zur Arbeitsmappe steht in `_rels/.rels`; `xl/workbook.xml` ist nur die Gewohnheit.
  const wurzel = [...beziehungen(lies("_rels/.rels")).values()].find((b) => b.typ.endsWith("/officeDocument"));
  const mappenPfad = wurzel === undefined ? "xl/workbook.xml" : aufloesen("", wurzel.ziel);
  const mappenXml = lies(mappenPfad);
  if (mappenXml === undefined) throw new Error("keine Arbeitsmappe");
  const mappenOrdner = ordnerVon(mappenPfad);
  const verweise = beziehungen(
    lies(aufloesen(mappenOrdner, `_rels/${mappenPfad.slice(mappenOrdner.length).replace(/^\//, "")}.rels`)),
  );
  const nachTyp = (endung: string) => {
    const b = [...verweise.values()].find((v) => v.typ.endsWith(endung));
    return b === undefined ? undefined : lies(aufloesen(mappenOrdner, b.ziel));
  };

  let basis1904 = false;
  let blattId: string | undefined;
  const mappenLeser = new TagLeser(mappenXml);
  while (mappenLeser.weiter()) {
    if (mappenLeser.schliesst) continue;
    if (mappenLeser.name === "workbookPr") {
      basis1904 = ["1", "true"].includes(attribut(mappenLeser.attribute, "date1904") ?? "");
    } else if (mappenLeser.name === "sheet") {
      blattId = attribut(mappenLeser.attribute, "(?:\\w+:)?id");
      break; // `workbookPr` steht im Schema vor den Blaettern.
    }
  }
  const blattZiel = blattId === undefined ? undefined : verweise.get(blattId)?.ziel;
  const blattXml = lies(blattZiel === undefined ? "xl/worksheets/sheet1.xml" : aufloesen(mappenOrdner, blattZiel));
  if (blattXml === undefined) throw new Error("kein Blatt");

  const geteilt = geteilteTexte(nachTyp("/sharedStrings"));
  const datum = datumsstile(nachTyp("/styles"));

  const saetze: string[][] = [];
  let zellenGesamt = 0;
  let zeichenGesamt = 0;
  const leser = new TagLeser(blattXml);
  while (leser.weiter()) {
    if (leser.leer || !leser.oeffnet("row")) continue;
    const zellen: string[] = [];
    let breite = 0;
    let naechste = 0;
    while (leser.weiterBis("row")) {
      if (!leser.oeffnet("c")) continue;
      const bezug = attribut(leser.attribute, "r");
      const index = bezug === undefined ? naechste : spaltenIndex(bezug);
      naechste = Math.max(naechste, index + 1);
      const wert = zellwert(leser, geteilt, datum, basis1904).trim();
      if (index < MAPPEN_GRENZEN.spalten) breite = Math.max(breite, index + 1);
      if (wert === "") {
        if (index < zellen.length) zellen[index] = "";
        continue;
      }
      hoechstens(index + 1, MAPPEN_GRENZEN.spalten, "Spalten");
      hoechstens(wert.length, MAPPEN_GRENZEN.zeichenJeZelle, IN_EINER_ZELLE);
      zeichenGesamt += wert.length;
      hoechstens(zeichenGesamt, MAPPEN_GRENZEN.zeichen, "Zeichen Text");
      while (zellen.length < index) zellen.push("");
      zellen[index] = wert;
    }
    if (!zellen.some((zelle) => zelle !== "")) continue;
    while (zellen.length < breite) zellen.push("");
    zellenGesamt += zellen.length;
    hoechstens(zellenGesamt, MAPPEN_GRENZEN.zellen, "Zellen");
    hoechstens(saetze.length, MAPPEN_GRENZEN.zeilen, "Zeilen");
    saetze.push(zellen);
  }

  const [spalten, ...zeilen] = saetze;
  return spalten === undefined ? null : { spalten, zeilen };
}

/** Der Wert der gerade geoeffneten Zelle; danach steht der Leser hinter `</c>`. */
function zellwert(leser: TagLeser, geteilt: string[], datum: boolean[], basis1904: boolean): string {
  if (leser.leer) return "";
  const typ = attribut(leser.attribute, "t") ?? "n";
  const stil = Number(attribut(leser.attribute, "s") ?? "0");
  let roh: string | undefined;
  let eingebettet: string | undefined;
  while (leser.weiterBis("c")) {
    if (leser.schliesst || leser.leer) continue;
    if (leser.name === "v") roh ??= leser.rumpf();
    else if (leser.name === "is") eingebettet ??= zeichenkettenText(leser);
  }
  if (typ === "inlineStr") return eingebettet ?? "";
  if (roh === undefined || typ === "e") return "";
  if (typ === "s") return geteilt[Number(roh)] ?? "";
  if (typ === "str") return zellenText(roh);
  if (typ === "b") return roh.trim() === "1" ? "true" : "false";
  if (typ === "d") return zellenText(roh).slice(0, 10);
  const zahl = Number(roh);
  if (!Number.isFinite(zahl)) return zellenText(roh);
  return (datum[stil] ? tagAusSeriennummer(zahl, basis1904) : null) ?? String(zahl);
}
