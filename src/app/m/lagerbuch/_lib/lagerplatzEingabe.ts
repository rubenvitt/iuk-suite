/**
 * IDA-476 — EINGABE DES STAMM- UND NACHFÜLLPLATZES, für Artikel (Handlager) und Bund-Lager-Zeile.
 *
 * Kein "use server": die Felder und die Prüfung teilen sich `_actions/artikel.ts` und
 * `_actions/lager.ts`. Alle Felder sind optional — fehlt eins, bleibt der gespeicherte Wert.
 */
import { z } from "zod";
import { EBENE_MAX } from "./domain/lagerplatz";
import type { LagerId } from "./konstanten";
import type { Leser } from "./lesepfade/bestand";
import { lagerSchraenke } from "./lesepfade/orte";

const leerZuNull = (w: unknown) => (typeof w === "string" && w.trim() === "" ? null : w);

const SchrankFeld = z.preprocess(leerZuNull, z.union([z.null(), z.string().min(1)])).optional();
const EbeneFeld = z.preprocess(
  leerZuNull,
  z.union([
    z.null(),
    z.coerce.number().int("Die Ebene muss eine ganze Zahl sein.").min(1, "Die Ebene muss mindestens 1 sein.").max(EBENE_MAX, `Die Ebene darf höchstens ${EBENE_MAX} sein.`),
  ]),
).optional();
const FachFeld = z.preprocess(
  leerZuNull,
  z.union([z.null(), z.string().trim().max(60, "Das Fach darf höchstens 60 Zeichen lang sein.").transform((w) => w.toUpperCase())]),
).optional();

export const PlatzFelder = {
  schrankId: SchrankFeld,
  ebene: EbeneFeld,
  nachfuellSchrankId: SchrankFeld,
  nachfuellEbene: EbeneFeld,
  nachfuellFach: FachFeld,
};

export type PlatzEingabe = {
  schrankId?: string | null; ebene?: number | null;
  nachfuellSchrankId?: string | null; nachfuellEbene?: number | null; nachfuellFach?: string | null;
};

/** Nur die geschickten Felder, bereit für `set(…)`. */
export function platzAenderung(v: PlatzEingabe): PlatzEingabe {
  const raus: PlatzEingabe = {};
  for (const k of ["schrankId", "ebene", "nachfuellSchrankId", "nachfuellEbene", "nachfuellFach"] as const) {
    if (v[k] !== undefined) (raus as Record<string, unknown>)[k] = v[k];
  }
  return raus;
}

/**
 * Ein Schrank muss zu DIESEM Lager gehören — sonst schickte der Check in ein fremdes Regal.
 * Gibt die Feldfehler zurück, `null` = alles gut.
 */
export function pruefePlatzSchraenke(db: Leser, lagerId: LagerId, v: PlatzEingabe): Record<string, string> | null {
  const eigene = new Set(lagerSchraenke(db, lagerId).map((o) => o.id));
  const fehler: Record<string, string> = {};
  if (v.schrankId && !eigene.has(v.schrankId)) fehler.schrankId = "Dieser Schrank gehört nicht zu diesem Lager. Wähl einen anderen.";
  if (v.nachfuellSchrankId && !eigene.has(v.nachfuellSchrankId)) {
    fehler.nachfuellSchrankId = "Dieser Schrank gehört nicht zu diesem Lager. Wähl einen anderen.";
  }
  return Object.keys(fehler).length > 0 ? fehler : null;
}
