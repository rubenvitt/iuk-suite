/**
 * CSV-Import der Stammdaten: reine Funktionen ohne Node-API, damit dieses Modul auch in der
 * Browser-Vorschau (Client-Insel) läuft. `import.ts` (Server) schreibt anhand des hier
 * erzeugten Plans (Spec §5.1; Plan Stufe 2, Entscheidung 7).
 */
import { fahrzeugEingabe, personEingabeMit, stichwortEingabe } from "./schemas";
import type { FahrzeugDTO, PersonDTO, Stammdatenart, StichwortDTO } from "./typen";

export const KOPFZEILEN: Record<Stammdatenart, readonly string[]> = {
  fahrzeuge: ["typ", "kennung", "ruf", "standort"],
  personal: ["name", "quali"],
  stichworte: ["gruppe", "name", "reihenfolge"],
};
/**
 * Frühere Kopfzeilen, die der Import weiter annimmt. Spalten, die `KOPFZEILEN` nicht mehr kennt,
 * liest er und verwirft sie: Eine vorhandene Personalliste mit Ortsverein (bis DRK-488) geht so
 * ohne Umbau durch.
 */
const FRUEHERE_KOPFZEILEN: Partial<Record<Stammdatenart, readonly string[]>> = {
  personal: ["name", "quali", "ov"],
};
export const MAX_CSV_ZEICHEN = 512 * 1024;
export const MAX_CSV_ZEILEN = 2000;

export type Importklasse = "neu" | "geaendert" | "unveraendert" | "fehler";
export interface Vorschauzeile {
  zeile: number;
  klasse: Importklasse;
  werte: Record<string, string>;
  fehler?: string;
  id?: string;
}
export type Importplan = { ok: true; art: Stammdatenart; zeilen: Vorschauzeile[] } | { ok: false; fehler: string };
export interface Importbestand {
  fahrzeuge: FahrzeugDTO[];
  personal: PersonDTO[];
  stichworte: StichwortDTO[];
  /** Die Kurzformen der Qualifikationen in Rangfolge; gegen sie prüft der Personalimport (IDA-282). */
  qualifikationen: string[];
}

/** Excel unter Windows speichert CSV als Windows-1252; ohne Rückfall würden aus „Jürgens“ Ersatzzeichen. */
export function dekodiere(bytes: Uint8Array): string {
  const ohneBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(ohneBom);
  } catch {
    return new TextDecoder("windows-1252").decode(ohneBom);
  }
}

/** Ein Datensatz mit der physischen Zeile der Datei, in der er beginnt (1-basiert). */
export interface CsvDatensatz {
  zeile: number;
  felder: string[];
}

/** RFC 4180: Felder in Anführungszeichen dürfen Trennzeichen, Zeilenumbrüche und verdoppelte Anführungszeichen enthalten. */
export function parseCsv(text: string): string[][] {
  return parseCsvMitZeilen(text).map((d) => d.felder);
}

/**
 * Wie `parseCsv`, merkt aber je Datensatz die Zeile der Datei, in der er beginnt. Leerzeilen
 * fallen weg, zählen aber mit, und ein Zeilenumbruch in einem Anführungsfeld schiebt die
 * Zählung weiter, ohne einen Datensatz zu beginnen — so zeigt „Zeile n“ auf die Zeile, die
 * man im Editor sieht. `\r\n` und ein einzelnes `\r` zählen je einmal.
 */
export function parseCsvMitZeilen(text: string): CsvDatensatz[] {
  const ohneBom = text.startsWith("﻿") ? text.slice(1) : text;
  const ersteZeile = ohneBom.split(/\r?\n/, 1)[0] ?? "";
  const trenner = ersteZeile.includes(";") ? ";" : ersteZeile.includes("\t") ? "\t" : ",";
  const saetze: CsvDatensatz[] = [];
  let feld = "";
  let zeile: string[] = [];
  let inAnf = false;
  let physisch = 1;
  let beginn = 1;
  for (let i = 0; i < ohneBom.length; i++) {
    const c = ohneBom[i];
    if (inAnf) {
      if (c === '"' && ohneBom[i + 1] === '"') {
        feld += '"';
        i++;
      } else if (c === '"') {
        inAnf = false;
      } else {
        feld += c;
        if (c === "\n" || (c === "\r" && ohneBom[i + 1] !== "\n")) physisch++;
      }
    } else if (c === '"' && feld === "") {
      inAnf = true;
    } else if (c === trenner) {
      zeile.push(feld);
      feld = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && ohneBom[i + 1] === "\n") i++;
      zeile.push(feld);
      feld = "";
      if (zeile.some((f) => f.trim() !== "")) saetze.push({ zeile: beginn, felder: zeile });
      zeile = [];
      physisch++;
      beginn = physisch;
    } else {
      feld += c;
    }
  }
  zeile.push(feld);
  if (zeile.some((f) => f.trim() !== "")) saetze.push({ zeile: beginn, felder: zeile });
  return saetze;
}

const SCHLUESSEL: Record<Stammdatenart, "kennung" | "name"> = { fahrzeuge: "kennung", personal: "name", stichworte: "name" };
const SCHLUESSEL_TEXT: Record<Stammdatenart, string> = { fahrzeuge: "Kennung", personal: "Name", stichworte: "Stichwort" };

/**
 * Vorschau/Probelauf: prüft und klassifiziert jede Zeile, schreibt aber nichts. Der Abgleich
 * mit dem Bestand läuft über den fachlichen Schlüssel (`kennung` bzw. `name`); bei Personal
 * kann derselbe Name mehrfach vorkommen — das wird zur Fehlerzeile „mehrdeutig“, nie zu einer
 * stillen Auswahl.
 */
export function planeImport(art: Stammdatenart, text: string, bestand: Importbestand): Importplan {
  if (text.length > MAX_CSV_ZEICHEN) return { ok: false, fehler: "Die Datei ist größer als 512 KB." };
  const roh = parseCsvMitZeilen(text);
  if (roh.length === 0) return { ok: false, fehler: "Die Datei ist leer." };
  const kopf = KOPFZEILEN[art];
  const gelesen = roh[0].felder.map((s) => s.trim().toLowerCase()).join(";");
  const alt = FRUEHERE_KOPFZEILEN[art];
  const spalten = gelesen === kopf.join(";") ? kopf : alt && gelesen === alt.join(";") ? alt : null;
  if (!spalten) return { ok: false, fehler: `Die Kopfzeile muss genau „${kopf.join(";")}“ lauten.` };
  if (roh.length - 1 > MAX_CSV_ZEILEN) return { ok: false, fehler: `Höchstens ${MAX_CSV_ZEILEN} Zeilen je Import.` };

  // Der fachliche Schlüssel (`kennung`/`name`) ist je nach Art auf einem anderen DTO-Feld zu
  // finden; die Tabellenweiche macht das hier unvermeidlich generisch.
  const vorhanden = bestand[art] as (FahrzeugDTO | PersonDTO | StichwortDTO)[];
  const schema = art === "fahrzeuge" ? fahrzeugEingabe : art === "personal" ? personEingabeMit(bestand.qualifikationen) : stichwortEingabe;
  const gesehen = new Map<string, number>();
  const zeilen = roh.slice(1).map(({ zeile, felder }): Vorschauzeile => {
    const werte = Object.fromEntries(kopf.map((k) => [k, (felder[spalten.indexOf(k)] ?? "").trim()]));
    if (felder.length !== spalten.length) {
      return { zeile, klasse: "fehler", werte, fehler: `${spalten.length} Spalten erwartet, ${felder.length} gefunden` };
    }
    const eingabe = {
      ...werte,
      ...(art === "stichworte" ? { reihenfolge: /^\d+$/.test(werte.reihenfolge) ? Number(werte.reihenfolge) : NaN } : {}),
      aktiv: true,
    };
    const geprueft = schema.safeParse(eingabe);
    if (!geprueft.success) return { zeile, klasse: "fehler", werte, fehler: geprueft.error.issues[0]?.message ?? "Diese Zeile lässt sich nicht lesen" };
    const daten = geprueft.data as Record<string, unknown>;
    const schluessel = String(daten[SCHLUESSEL[art]]);
    const frueher = gesehen.get(schluessel);
    if (frueher !== undefined) return { zeile, klasse: "fehler", werte, fehler: `${SCHLUESSEL_TEXT[art]} steht schon in Zeile ${frueher}` };
    gesehen.set(schluessel, zeile);
    const treffer = vorhanden.filter((v) => (v as unknown as Record<string, unknown>)[SCHLUESSEL[art]] === schluessel);
    if (treffer.length > 1) return { zeile, klasse: "fehler", werte, fehler: `mehrdeutig: ${treffer.length} Personen heißen so` };
    if (treffer.length === 0) return { zeile, klasse: "neu", werte };
    const alt = treffer[0] as unknown as Record<string, unknown>;
    const gleich = Object.entries(daten).every(([k, v]) => alt[k] === v);
    return { zeile, klasse: gleich ? "unveraendert" : "geaendert", werte, id: String(alt.id) };
  });
  return { ok: true, art, zeilen };
}
