import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openModuleDatabase } from "@/core/db";
import * as schema from "../_db/schema";
import { GRUPPE } from "./testAkteure";

/**
 * Frische In-Memory-DB mit den echten Migrationen (Audit-Trigger und Volltextsuche eingeschlossen) und den beiden
 * Testgruppen aus `testAkteure.ts` (WIKI-3): „Test I&K“ mit `IUK` als Mitglied und „Test UAV“ ohne Mitglieder.
 */
export function testDb() {
  const db = drizzle(openModuleDatabase(":memory:"), { schema });
  migrate(db, { migrationsFolder: "src/app/m/wiki/_db/migrations" });
  db.insert(schema.gruppen).values([
    { id: GRUPPE.iuk, name: "Test I&K", sortierung: 0, angelegtAm: 1, geaendertAm: 1 },
    { id: GRUPPE.uav, name: "Test UAV", sortierung: 1, angelegtAm: 1, geaendertAm: 1 },
  ]).run();
  db.insert(schema.gruppenMitglieder).values({ gruppeId: GRUPPE.iuk, nutzer: "sub-iuk", name: "Funkerin", angelegtAm: 1 }).run();
  return db;
}
export type TestDb = ReturnType<typeof testDb>;
