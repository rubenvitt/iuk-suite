/**
 * IDA-449 — HAT DIESE EINHEIT DEN SCHRITT „FAHRZEUG", UND WELCHE LISTE? Gelesen von der Check-Seite
 * (für die Insel) und vom Abschluss (für die Prüfung), damit beide dieselbe Antwort haben.
 *
 * Nur eine Einheit der Art Fahrzeug, nie eine Tasche und nie eine noch nicht zugeordnete (`null`): ein
 * Rundgang um einen Rucksack fragte nach Öl. Ob es ein Anhänger ist und welchen Kilometerstand die Akte
 * kennt, sagt die Fahrzeugverwaltung über die Verknüpfung (`lagerorte.stammId`), und zwar nur über ihre
 * Veröffentlichung (`fahrzeuge/_lib/bereitstellung.ts`).
 *
 * ⚠️ DIE FAHRZEUGVERWALTUNG DARF DEN CHECK NICHT KOSTEN. Ist sie nicht erreichbar oder die Einheit
 * nicht verknüpft, gilt die Liste für Fahrzeuge ohne bekannten Kilometerstand.
 */
import { eq } from "drizzle-orm";
import { fahrzeugFuerCheck } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import type { DB } from "../../_db/client";
import { lagerorte } from "../../_db/schema";
import type { FahrzeugArt } from "../domain/fahrzeugpruefung";

export type FahrzeugpruefungKontext = {
  art: FahrzeugArt;
  /** Der Kilometerstand der Fahrzeugakte, `null` = nicht erfasst oder nicht verknüpft. */
  kmAkte: number | null;
  /** Die Verknüpfung zur Fahrzeugverwaltung, `null` = keine. */
  stammId: string | null;
};

export function fahrzeugpruefungFuer(
  einheit: Pick<typeof lagerorte.$inferSelect, "einheitenart" | "stammId">,
  lies: typeof fahrzeugFuerCheck = fahrzeugFuerCheck,
): FahrzeugpruefungKontext | null {
  if (einheit.einheitenart !== "fahrzeug") return null;
  if (!einheit.stammId) return { art: "fahrzeug", kmAkte: null, stammId: null };
  try {
    const f = lies(einheit.stammId);
    return f ? { art: f.art, kmAkte: f.km, stammId: einheit.stammId } : { art: "fahrzeug", kmAkte: null, stammId: null };
  } catch {
    return { art: "fahrzeug", kmAkte: null, stammId: einheit.stammId };
  }
}

/** Dasselbe für eine Einheit nach ihrer Kennung — für die Check-Seite, deren Liste die Verknüpfung nicht trägt. */
export function fahrzeugpruefungFuerEinheit(db: DB, lagerortId: string): FahrzeugpruefungKontext | null {
  const e = db.select({ einheitenart: lagerorte.einheitenart, stammId: lagerorte.stammId })
    .from(lagerorte).where(eq(lagerorte.id, lagerortId)).get();
  return e ? fahrzeugpruefungFuer(e) : null;
}
