import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { moduleDbPath, openModuleDatabase } from "@/core/db";

/**
 * Nur für Tests: legt die genannten Modul-Datenbanken im aktuellen `DATA_DIR` an, dazu immer
 * das Audit-Protokoll — jede Zugriffsverweigerung schreibt dorthin, teils mit verschlucktem Fehler.
 *
 * `migrateAllModules()` legt ALLE an. In einem `beforeEach` kostet das je Fall über 20
 * Datenbanken und wächst mit jedem neuen Modul; auf einem langsamen CI-Rechner riss es die
 * 10 Sekunden des Hooks und hielt die Auslieferung auf (IDA-500).
 *
 * Der Ordner wird aus dem Schlüssel gebildet statt aus `MODULE_MIGRATIONS` gelesen, weil
 * `core/bootstrap` die Hintergrunddienste aller Module mitlädt. Ein falscher Schlüssel wirft.
 */
export function migriereModule(...keys: [string, ...string[]]): void {
  for (const key of keys) migriere(key, `src/app/m/${key}/_db/migrations`);
  migriere("audit", "src/core/audit/_db/migrations");
}

function migriere(key: string, migrationsFolder: string): void {
  const sqlite = openModuleDatabase(moduleDbPath(key));
  migrate(drizzle(sqlite), { migrationsFolder });
  sqlite.close();
}
