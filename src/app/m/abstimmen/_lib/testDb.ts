import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openModuleDatabase } from "@/core/db";
import * as schema from "../_db/schema";
import type { AbstimmenDb } from "../_db/client";

/** Frische In-Memory-DB mit den echten Migrationen (inklusive Audit-Trigger). */
export function testDb(): AbstimmenDb {
  const db = drizzle(openModuleDatabase(":memory:"), { schema });
  migrate(db, { migrationsFolder: "src/app/m/abstimmen/_db/migrations" });
  return db as unknown as AbstimmenDb;
}
