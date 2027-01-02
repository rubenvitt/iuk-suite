/**
 * Geräte, die nur in der Gerätewartung stehen, am Fahrzeugblatt unter ihrem Fach (nur lesend). Quelle ist
 * die eine Veröffentlichung der Wartung (`wartung/_lib/bereitstellung.ts`); ihre Datenbank liest das
 * Lagerbuch nie direkt.
 *
 * ⚠️ DIE ANZEIGE DARF DIE SEITE NICHT KOSTEN: ist die Wartung nicht erreichbar, gibt es eben keine
 * Gruppen. Und nur ein Stammfahrzeug hat Wartungsgeräte (`stammId`); eine Einheit ohne bleibt leer.
 */
import { aktenZuLagerbuch, wartungsgeraeteAufFahrzeug } from "@/app/m/wartung/_lib/bereitstellung";
import { getDb, type DB } from "../_db/client";
import { bereitgestellteGeraete } from "./bereitstellung";

export const UNBESTAETIGT = "Wartung muss noch bestätigen";

export interface Wartungsstand {
  /** Geräte-ID → ID der Akte in der Gerätewartung. */
  akten: ReadonlyMap<string, string>;
  /** Im Dienst und ohne Akte. „Im Dienst“ wie in der Bereitstellung, sonst stünde hier etwas, das die Wartung nicht anbietet. */
  offen: ReadonlySet<string>;
}

/** Was die Gerätewartung bestätigt hat (IDA-559); `null`, wenn sie nicht erreichbar ist: dann sagt das Lagerbuch nichts dazu. */
export function wartungsstand(db: DB = getDb()): Wartungsstand | null {
  try {
    const akten = aktenZuLagerbuch();
    return { akten, offen: new Set(bereitgestellteGeraete(db).filter((g) => g.aktiv && !akten.has(g.id)).map((g) => g.id)) };
  } catch (fehler) {
    console.error("[lagerbuch] Gerätewartung nicht lesbar:", fehler instanceof Error ? fehler.message : fehler);
    return null;
  }
}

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
