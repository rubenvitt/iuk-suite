/**
 * IDA-461 — DAS ABLAUFDATUM DES ERSTE-HILFE-KASTENS IM CHECK.
 *
 * Der Kasten ist ein Gerät vom Typ „Objekt" und trägt sein Datum in `geraete.ablaufdatum`
 * („YYYY-MM-DD", in der Verwaltung als „Ablaufdatum (optional)"). Auf dem Kasten steht aber ein
 * MONAT. Der Check fragt deshalb den Monat ab und speichert dessen letzten Tag: bis dahin gilt der
 * Kasten. Ein in der Verwaltung tagesgenau gepflegtes Datum bleibt stehen, solange die Helferin
 * denselben Monat abliest.
 *
 * Kein `"use client"` (Falle 6, `CLAUDE.md`): der Server prüft dieselbe Form und rechnet denselben Tag.
 */
import { MONAT_REGEX } from "../konstanten";
import { objektAblauf, type DatumFaelligkeit } from "./geraet";

/** „2028-02" → „2028-02-29": der letzte Tag des Monats. */
export function monatsEnde(monat: string): string {
  const [jahr, m] = monat.split("-").map(Number);
  const tag = new Date(Date.UTC(jahr, m, 0)).getUTCDate();
  return `${monat}-${String(tag).padStart(2, "0")}`;
}

/** „2028-02-29" → „2028-02"; ohne Datum leer. */
export const monatVon = (tag: string | null | undefined): string => (tag ? tag.slice(0, 7) : "");

/** „2028-02" → „02/2028", wie es auf dem Kasten steht. */
export const monatText = (monat: string): string => `${monat.slice(5, 7)}/${monat.slice(0, 4)}`;

/**
 * Der Tag, der nach der Eingabe im Check gilt. Eine gültige Eingabe in einem ANDEREN Monat als dem
 * gespeicherten ersetzt ihn; sonst bleibt, was gespeichert ist. Eine leere oder halbe Eingabe löscht
 * nichts — der Check trägt Daten ein, er entfernt keine.
 */
export function ablaufNachEingabe(gespeichert: string | null, eingabe: string | undefined): string | null {
  if (eingabe !== undefined && MONAT_REGEX.test(eingabe) && eingabe !== monatVon(gespeichert)) {
    return monatsEnde(eingabe);
  }
  return gespeichert;
}

export type KastenAblauf = { tag: string | null; monat: string; stand: DatumFaelligkeit };

/** Was die Zeile im Check zeigt: der geltende Tag, sein Monat und die Ampel dazu. */
export function kastenAblauf(gespeichert: string | null, eingabe: string | undefined, now: Date): KastenAblauf {
  const tag = ablaufNachEingabe(gespeichert, eingabe);
  return { tag, monat: monatVon(tag), stand: objektAblauf(tag, now) };
}
