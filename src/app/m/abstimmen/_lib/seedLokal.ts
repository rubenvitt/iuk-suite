import type { AbstimmenDb } from "../_db/client";

/** Lokale Demodaten — bewusst NICHT am Boot. Anfangs leer; die Aufgaben für Wahl und Umfrage füllen es. */
export async function seedLokalAbstimmen(_db: AbstimmenDb, _jetzt = Date.now()): Promise<string[]> {
  return [];
}
