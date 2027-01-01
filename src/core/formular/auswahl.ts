import { Children, isValidElement, type ReactNode } from "react";
import { falte } from "@/core/suche";

/**
 * AUSWAHLFELDER FILTERN BEIM TIPPEN (IDA-537), suiteweit über den `ConfigProvider`
 * (`AntdProvider`). Gesucht wird in der sichtbaren Beschriftung, nie im `value` (der ist oft eine
 * ID). Mehrere Wörter müssen alle vorkommen; Treffer am Anfang der Beschriftung stehen oben, danach
 * Treffer am Wortanfang, dann der Rest in der alten Reihenfolge.
 *
 * ⚠️ Ein `AutoComplete` erbt diese Vorgabe mit, obwohl antd es ohne Filter ausliefert. Kommen seine
 * Vorschläge schon gefiltert vom Server, verschwänden Treffer über E-Mail oder Kennung. Darum trägt
 * JEDES `AutoComplete` ein eigenes `showSearch` (`vorschlagSuche(…)` oder `OHNE_FILTER`);
 * `auswahl.test.tsx` riegelt das ab.
 *
 * Bewusst ohne `"use client"` (Falle 6): reine Funktionen und Werte.
 */
type Option = { label?: ReactNode; value?: unknown; suche?: unknown; keywords?: unknown };

function text(knoten: ReactNode): string {
  if (typeof knoten === "string" || typeof knoten === "number") return String(knoten);
  if (Array.isArray(knoten)) return Children.toArray(knoten).map(text).join(" ");
  if (isValidElement<{ children?: ReactNode }>(knoten)) return text(knoten.props.children);
  return "";
}

/** Wonach gesucht wird: die Beschriftung samt `keywords`/`suche` der Option, sonst ihr Wert. */
export function optionsText(option: Option | undefined): string {
  if (!option) return "";
  const beschriftung = text(option.label) || (typeof option.label === "undefined" ? String(option.value ?? "") : "");
  return falte([beschriftung, option.keywords, option.suche].filter((x) => typeof x === "string").join(" "))
    || falte(String(option.value ?? ""));
}

export function optionTrifft(eingabe: string, option: Option | undefined): boolean {
  const heu = optionsText(option);
  return falte(eingabe).split(" ").every((wort) => heu.includes(wort));
}

function rang(begriff: string, option: Option): number {
  const heu = optionsText(option);
  if (heu.startsWith(begriff)) return 0;
  return heu.split(/[\s(/·,–-]+/).some((wort) => wort.startsWith(begriff)) ? 1 : 2;
}

/** Nur der Rang entscheidet; `sort` ist stabil, gleiche Ränge behalten ihre Reihenfolge. */
export function nachAnfang(a: Option, b: Option, info: { searchValue: string }): number {
  const begriff = falte(info.searchValue);
  return begriff === "" ? 0 : rang(begriff, a) - rang(begriff, b);
}

export const AUSWAHL_SUCHE = { filterOption: optionTrifft, filterSort: nachAnfang };

/** Für ein `AutoComplete`, dessen Vorschläge schon gefiltert ankommen. */
export const OHNE_FILTER = { filterOption: false } as const;

/**
 * Für ein `AutoComplete` mit fester Vorschlagsliste. Steht im Feld genau ein Vorschlag, zeigt die
 * Liste trotzdem alle: wer ein ausgefülltes Feld öffnet, will wechseln und nicht erst löschen.
 */
export function vorschlagSuche(vorschlaege: readonly string[]) {
  const bekannt = new Set(vorschlaege.map(falte));
  return {
    filterOption: (eingabe: string, option: Option | undefined) =>
      bekannt.has(falte(eingabe)) || optionTrifft(eingabe, option),
    filterSort: (a: Option, b: Option, info: { searchValue: string }) =>
      bekannt.has(falte(info.searchValue)) ? 0 : nachAnfang(a, b, info),
  };
}

/** Vorgabe für jedes antd-`Select` der Suite; ein eigenes `showSearch` geht weiter vor. */
export const AUSWAHL_VORGABEN = { showSearch: AUSWAHL_SUCHE } as const;
