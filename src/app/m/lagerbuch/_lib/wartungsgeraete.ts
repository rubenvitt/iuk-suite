/**
 * Geräte, die nur in der Gerätewartung stehen, am Fahrzeugblatt unter ihrem Fach (nur lesend). Quelle ist
 * die eine Veröffentlichung der Wartung (`wartung/_lib/bereitstellung.ts`); ihre Datenbank liest das
 * Lagerbuch nie direkt.
 *
 * ⚠️ DIE ANZEIGE DARF DIE SEITE NICHT KOSTEN: ist die Wartung nicht erreichbar, gibt es eben keine
 * Gruppen. Und nur ein Stammfahrzeug hat Wartungsgeräte (`stammId`); eine Einheit ohne bleibt leer.
 */
import { wartungsgeraeteAufFahrzeug } from "@/app/m/wartung/_lib/bereitstellung";

export interface WartungsFachGruppe {
  /** Leer: kein Fach eingetragen. */
  fach: string;
  namen: string[];
}

/** Nach Fach gruppiert, in der Reihenfolge des ersten Auftretens; Geräte ohne Fach zuletzt. */
export function nachFach(geraete: readonly { name: string; fach: string }[]): WartungsFachGruppe[] {
  const gruppen = new Map<string, string[]>();
  for (const g of geraete) {
    const fach = g.fach.trim();
    gruppen.set(fach, [...(gruppen.get(fach) ?? []), g.name]);
  }
  const alle = Array.from(gruppen, ([fach, namen]) => ({ fach, namen }));
  return [...alle.filter((x) => x.fach !== ""), ...alle.filter((x) => x.fach === "")];
}

export function wartungsgeraeteJeFach(stammId: string | null): WartungsFachGruppe[] {
  if (!stammId) return [];
  try {
    return nachFach(wartungsgeraeteAufFahrzeug(stammId));
  } catch {
    return [];
  }
}
