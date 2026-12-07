/**
 * ÜBERBESTAND, DEN DAS GERÄT SICH MERKT — IDA-444.
 *
 * Was nach einem Check zu viel an Bord bleibt (nicht in die Entnahmebox gelegt, oder beim
 * Auffüllen mehr hineingelegt, als gefehlt hat), merkt sich das Telefon 48 Stunden lang. Es
 * erinnert auf den Startseiten des Helfer-Zweigs daran („Erledigt" nimmt die Zeile weg) und im
 * nächsten Check am Fach, sobald es aufgedeckt ist.
 *
 * ⚠️ NUR AUF DEM GERÄT, NIE AUF DEM SERVER (Entscheidung 02.12.2026): keine Verwaltung, kein
 * Journal, keine Liste für andere. Ein anderes Telefon weiß davon nichts, und das ist gewollt.
 *
 * KEIN "use client": nur Funktionen und ein Speicher für `useSyncExternalStore`, kein Hook
 * (Falle 6, `CLAUDE.md`). Dieselben Funktionen lesen die Insel und die Tests.
 */
import { wanduhr } from "@/core/zeit";
import { ueberschuss } from "./domain/sollBereich";
import type { Einheitenart } from "./konstanten";

/** Entscheidung 05.12.2026: so lange erinnert das Gerät, danach vergisst es die Zeile. */
export const FRIST_MS = 48 * 60 * 60 * 1000;

export const SCHLUESSEL = "lagerbuch:ueberbestand:v1";

export type UeberbestandEintrag = {
  fahrzeugId: string;
  fahrzeugName: string;
  einheitenart: Einheitenart | null;
  sollPositionId: string;
  fachLabel: string;
  artikelName: string;
  /** Was nach dem Check über „OK bis" an Bord blieb, immer > 0. */
  menge: number;
  /** Wann der Check abgeschlossen wurde, der es gesehen hat (ms). */
  seit: number;
};

/** Eine Position des abgeschlossenen Checks, wie sie gesendet wurde. */
export type CheckPositionFuerMerkliste = {
  sollPositionId: string;
  fachLabel: string;
  artikelName: string;
  soll: number;
  sollMax: number | null;
  ist: number;
  /** Bestätigt aufgefüllt, auch über die Lücke hinaus. */
  aufgefuellt: number;
  /** Bestätigt in die Entnahmebox gelegt. */
  inBox: number;
};

/**
 * Was nach dem Check zu viel an Bord bleibt: gezählt, plus aufgefüllt, minus in die Box — über
 * der Obergrenze („OK bis", sonst das Soll).
 *
 * ⚠️ DAS BESTÄTIGTE, NICHT DAS GEBUCHTE. Der Server kappt die Nachfüllung am Handlagerbestand
 * und sagt es auf dem Fertig-Schirm; was die Helferin hineingelegt hat, liegt trotzdem im Fach.
 */
export function bleibtZuViel(p: CheckPositionFuerMerkliste): number {
  return ueberschuss(p.ist + p.aufgefuellt - p.inBox, p.soll, p.sollMax);
}

/** Nur gültige, noch nicht abgelaufene Einträge. Alles andere fällt still weg. */
export function gueltige(roh: unknown, jetzt: number): UeberbestandEintrag[] {
  if (!Array.isArray(roh)) return [];
  return roh.filter((e): e is UeberbestandEintrag =>
    !!e && typeof e === "object"
    && typeof e.fahrzeugId === "string" && typeof e.fahrzeugName === "string"
    && typeof e.sollPositionId === "string" && typeof e.fachLabel === "string"
    && typeof e.artikelName === "string"
    && Number.isInteger(e.menge) && e.menge > 0
    && typeof e.seit === "number" && Number.isFinite(e.seit)
    && jetzt - e.seit < FRIST_MS && e.seit <= jetzt + 60_000)
    .map((e) => ({ ...e, einheitenart: e.einheitenart === "fahrzeug" || e.einheitenart === "tasche" ? e.einheitenart : null }));
}

/**
 * Der neue Stand nach einem abgeschlossenen Check: JEDE gezählte Position ersetzt, was das
 * Gerät für sie wusste — auch mit 0 (dann ist die Zeile weg). Was dieser Check nicht gezählt hat
 * (Kurzcheck), bleibt stehen.
 */
export function nachCheck(
  bisher: readonly UeberbestandEintrag[],
  check: {
    fahrzeug: { id: string; name: string; einheitenart: Einheitenart | null };
    positionen: readonly CheckPositionFuerMerkliste[];
    jetzt: number;
  },
): UeberbestandEintrag[] {
  const gezaehlt = new Set(check.positionen.map((p) => p.sollPositionId));
  const bleiben = bisher.filter((e) => !(e.fahrzeugId === check.fahrzeug.id && gezaehlt.has(e.sollPositionId)));
  const neu = check.positionen.flatMap((p): UeberbestandEintrag[] => {
    const menge = bleibtZuViel(p);
    return menge > 0 ? [{
      fahrzeugId: check.fahrzeug.id, fahrzeugName: check.fahrzeug.name,
      einheitenart: check.fahrzeug.einheitenart,
      sollPositionId: p.sollPositionId, fachLabel: p.fachLabel, artikelName: p.artikelName,
      menge, seit: check.jetzt,
    }] : [];
  });
  return [...bleiben, ...neu];
}

/** Ohne diesen einen Eintrag („Erledigt"). */
export function ohne(
  bisher: readonly UeberbestandEintrag[],
  e: Pick<UeberbestandEintrag, "fahrzeugId" | "sollPositionId">,
): UeberbestandEintrag[] {
  return bisher.filter((x) => !(x.fahrzeugId === e.fahrzeugId && x.sollPositionId === e.sollPositionId));
}

/*
 * ---------------------------------------------------------------------------------------------
 * DIE TEXTE. „seit gestern" auf der Startseite, „gestern lagen hier …" am Fach. Gestern heißt
 * der Kalendertag in der Suite-Zone (`core/zeit`), nicht „vor 24 Stunden": ein Check um 23 Uhr
 * ist am Morgen danach „gestern".
 * ---------------------------------------------------------------------------------------------
 */

function tageZurueck(seit: number, jetzt: number): number {
  const a = wanduhr(seit);
  const b = wanduhr(jetzt);
  return Math.round((Date.UTC(b.jahr, b.monat - 1, b.tag) - Date.UTC(a.jahr, a.monat - 1, a.tag)) / 86_400_000);
}

type Abstand =
  | { art: "eben" }
  | { art: "minuten" | "stunden"; n: number }
  | { art: "gestern" | "vorgestern" };

function abstand(seit: number, jetzt: number): Abstand {
  const tage = tageZurueck(seit, jetzt);
  if (tage >= 2) return { art: "vorgestern" };
  if (tage === 1) return { art: "gestern" };
  const minuten = Math.floor(Math.max(0, jetzt - seit) / 60_000);
  if (minuten < 2) return { art: "eben" };
  if (minuten < 60) return { art: "minuten", n: minuten };
  return { art: "stunden", n: Math.floor(minuten / 60) };
}

/** „seit eben" · „seit 20 Minuten" · „seit einer Stunde" · „seit 5 Stunden" · „seit gestern". */
export function seitText(seit: number, jetzt: number): string {
  const a = abstand(seit, jetzt);
  switch (a.art) {
    case "eben": return "seit eben";
    case "minuten": return `seit ${a.n} Minuten`;
    case "stunden": return a.n === 1 ? "seit einer Stunde" : `seit ${a.n} Stunden`;
    case "gestern": return "seit gestern";
    case "vorgestern": return "seit vorgestern";
  }
}

/** „eben" · „vor 20 Minuten" · „vor einer Stunde" · „vor 5 Stunden" · „gestern" · „vorgestern". */
export function wannText(seit: number, jetzt: number): string {
  const a = abstand(seit, jetzt);
  switch (a.art) {
    case "eben": return "eben";
    case "minuten": return `vor ${a.n} Minuten`;
    case "stunden": return a.n === 1 ? "vor einer Stunde" : `vor ${a.n} Stunden`;
    case "gestern": return "gestern";
    case "vorgestern": return "vorgestern";
  }
}

/** „Auf RTW 1" · „In Notfallrucksack 1" — der Satzanfang der Erinnerung. */
export function aufDerEinheit(e: Pick<UeberbestandEintrag, "fahrzeugName" | "einheitenart">): string {
  return `${e.einheitenart === "fahrzeug" ? "Auf" : "In"} ${e.fahrzeugName}`;
}

/** „Auf RTW 1 liegen seit gestern 3 × Kühlkompresse zu viel." */
export function erinnerungsSatz(e: UeberbestandEintrag, jetzt: number): string {
  return `${aufDerEinheit(e)} ${e.menge === 1 ? "liegt" : "liegen"} ${seitText(e.seit, jetzt)} `
    + `${e.menge} × ${e.artikelName} zu viel.`;
}

/** „Vor 5 Stunden lagen hier 3 zu viel." — am Fach im nächsten Check. */
export function fachSatz(e: UeberbestandEintrag, jetzt: number): string {
  const wann = wannText(e.seit, jetzt);
  return `${wann.charAt(0).toLocaleUpperCase("de")}${wann.slice(1)} `
    + `${e.menge === 1 ? "lag" : "lagen"} hier ${e.menge} zu viel.`;
}

/*
 * ---------------------------------------------------------------------------------------------
 * DER SPEICHER. `localStorage` kann werfen (privates Fenster, gesperrte Website-Daten, voll);
 * dann trägt ein flüchtiger Stand bis zum Neuladen — dasselbe Muster wie `core/entwurf/ablage.ts`.
 * Der Schnappschuss ist die ROHE Zeichenkette: `useSyncExternalStore` vergleicht per `Object.is`,
 * und gleiche Zeichenketten sind gleich. Geparst und nach Frist gefiltert wird beim Lesen.
 * ---------------------------------------------------------------------------------------------
 */

let fluechtig: string | null = null;
const zuhoerer = new Set<() => void>();

function speicher(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Der rohe Stand für `useSyncExternalStore`; `null` = nichts gemerkt. */
export function merklisteRoh(): string | null {
  if (fluechtig !== null) return fluechtig;
  try {
    return speicher()?.getItem(SCHLUESSEL) ?? null;
  } catch {
    return null;
  }
}

/** Auf dem Server gibt es keine Merkliste. */
export function merklisteRohServer(): string | null {
  return null;
}

export function ausRoh(roh: string | null, jetzt: number): UeberbestandEintrag[] {
  if (roh === null) return [];
  try {
    return gueltige(JSON.parse(roh), jetzt);
  } catch {
    return [];
  }
}

export function leseMerkliste(jetzt: number): UeberbestandEintrag[] {
  return ausRoh(merklisteRoh(), jetzt);
}

export function schreibeMerkliste(eintraege: readonly UeberbestandEintrag[]): void {
  const text = eintraege.length === 0 ? null : JSON.stringify(eintraege);
  fluechtig = text;
  try {
    const s = speicher();
    if (s) {
      if (text === null) s.removeItem(SCHLUESSEL);
      else s.setItem(SCHLUESSEL, text);
      fluechtig = null;
    }
  } catch {
    /* der flüchtige Stand trägt bis zum Neuladen */
  }
  for (const f of zuhoerer) f();
}

export function abonniereMerkliste(beiAenderung: () => void): () => void {
  zuhoerer.add(beiAenderung);
  // Ein zweiter Tab schreibt in denselben Speicher.
  const beiSpeicher = (e: StorageEvent) => {
    if (e.key === null || e.key === SCHLUESSEL) beiAenderung();
  };
  globalThis.addEventListener?.("storage", beiSpeicher);
  return () => {
    zuhoerer.delete(beiAenderung);
    globalThis.removeEventListener?.("storage", beiSpeicher);
  };
}

/** Nach einem abgeschlossenen Check: den Stand des Geräts nachziehen. */
export function merkeNachCheck(check: Parameters<typeof nachCheck>[1]): void {
  schreibeMerkliste(nachCheck(leseMerkliste(check.jetzt), check));
}

/** „Erledigt". */
export function vergiss(e: Pick<UeberbestandEintrag, "fahrzeugId" | "sollPositionId">, jetzt: number): void {
  schreibeMerkliste(ohne(leseMerkliste(jetzt), e));
}

/** Nur für Tests. */
export function vergissFluechtig(): void {
  fluechtig = null;
}
