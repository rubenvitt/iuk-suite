import type { SuiteNavItem } from "@/core/shell/types";

/**
 * BEREICHE EINER LANGEN MODULNAVIGATION (IDA-538). Die Liste bleibt flach: ein Eintrag mit `unter`
 * gehört zum Bereich mit diesem `key`. Das Menü führt nur die Bereiche, alles andere (aktiver
 * Eintrag, Ortstitel, „Springen zu") rechnet weiter über die ganze Liste. Ohne `unter` ist jeder
 * Eintrag sein eigener Bereich, also das Menü von vorher.
 */
export function menuepunkte(nav: readonly SuiteNavItem[]): SuiteNavItem[] {
  return nav.filter((e) => !e.unter);
}

/** Der Bereich, zu dem ein Eintrag gehört; der Bereich selbst gehört zu sich. */
export function bereichVon(nav: readonly SuiteNavItem[], key: string): string {
  return nav.find((e) => e.key === key)?.unter ?? key;
}

/** Die Seiten eines Bereichs, die Bereichsseite zuerst, sonst in Listenfolge. */
export function seitenDesBereichs(nav: readonly SuiteNavItem[], bereich: string): SuiteNavItem[] {
  return [...nav.filter((e) => e.key === bereich), ...nav.filter((e) => e.unter === bereich)];
}

/** Beschriftung eines Eintrags im Menü. */
export const menueTitel = (e: SuiteNavItem): string => e.menueTitel ?? e.title;
