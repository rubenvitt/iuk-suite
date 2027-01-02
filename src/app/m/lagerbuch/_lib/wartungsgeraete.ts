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
import { bereitgestellteGeraete, VORSATZ, type Bestand } from "./bereitstellung";
import { moduleUrl } from "@/core/shell/moduleUrl";

export const UNBESTAETIGT = "Wartung muss noch bestätigen";

export interface Wartungsstand {
  /** ID im Bestand → ID der Akte in der Gerätewartung. */
  akten: ReadonlyMap<string, string>;
  /** Im Dienst und ohne Akte. „Im Dienst“ wie in der Bereitstellung, sonst stünde hier etwas, das die Wartung nicht anbietet. */
  offen: ReadonlySet<string>;
}

/** Die Akte in der Gerätewartung (IDA-477); ohne Akte oder ohne Adresse der Wartung kein Verweis. */
export function aktenAdresse(akte: string | undefined): string | null {
  const basis = moduleUrl("wartung");
  return akte && basis ? `${basis.replace(/\/$/, "")}/geraete/${akte}` : null;
}

/** Was die Gerätewartung von einem Bestand bestätigt hat (IDA-559); `null`, wenn sie nicht erreichbar ist: dann sagt das Lagerbuch nichts dazu. */
export function wartungsstand(bestand: Bestand, db: DB = getDb()): Wartungsstand | null {
  try {
    const alle = aktenZuLagerbuch();
    const akten = new Map<string, string>();
    const offen = new Set<string>();
    for (const g of bereitgestellteGeraete(db)) {
      if ((g.typ === "bz" || g.typ === "sauerstoff" ? g.typ : "geraete") !== bestand) continue;
      const id = g.id.slice(VORSATZ[bestand].length);
      const akte = alle.get(g.id);
      if (akte) akten.set(id, akte);
      else if (g.aktiv) offen.add(id);
    }
    return { akten, offen };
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
