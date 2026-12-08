/**
 * Das Leeren der Urne (`auszaehlen`) soll die Chiffren auch von der Platte tilgen. SQLite löscht sonst nur den
 * Verweis: der Zeileninhalt bleibt auf der freien Seite stehen, und im WAL-Modus (so läuft die Moduldatenbank)
 * liegt zusätzlich die alte Seitenfassung im `-wal`, bis ein Checkpoint sie überschreibt.
 *
 * Darum beides zusammen: `secure_delete = ON` überschreibt gelöschte Inhalte mit Nullen (in den Seiten, die der
 * Löschlauf schreibt), und `wal_checkpoint(TRUNCATE)` bringt diese genullten Seiten in die Hauptdatei und leert das
 * WAL. Eines ohne das andere tilgt nichts. Ein offener Leser kann den Checkpoint aufhalten (Rückgabe `busy`);
 * dann bleibt die alte Fassung bis zum nächsten Checkpoint des Betriebs stehen — das hält README „Ehrliche
 * Restgrenzen" ohnehin fest (Sicherungen und Kopien aus der laufenden Wahl sind nicht abgedeckt).
 *
 * `secure_delete` gilt je Verbindung; es wird nur für die Dauer der Arbeit gesetzt und danach auf den vorigen
 * Stand zurückgestellt, damit keine andere Abfrage über diese Verbindung langsamer wird.
 */
import type Database from "better-sqlite3";
import type { AbstimmenDb } from "../../../_db/client";

/** Die rohe Verbindung unter drizzle (`$client`; der Typ von `getModuleDb` führt sie nicht). */
export const verbindung = (db: AbstimmenDb): Database.Database => (db as unknown as { $client: Database.Database }).$client;

export function mitSicheremLoeschen<T>(db: AbstimmenDb, arbeit: () => T): T {
  const sqlite = verbindung(db);
  const vorher = sqlite.pragma("secure_delete", { simple: true });
  sqlite.pragma("secure_delete = ON");
  let ergebnis: T;
  try {
    ergebnis = arbeit();
  } finally {
    sqlite.pragma(`secure_delete = ${vorher}`);
  }
  sqlite.pragma("wal_checkpoint(TRUNCATE)");
  return ergebnis;
}
