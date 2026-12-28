import { describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { AUDIT_SOURCES, AUDIT_TABLES, auditMigrationsFolder, type AuditTableDecision } from "./catalog";
import { registerAuditFunctions, withAuditContext } from "./context";

function assertUpdateColumnCoverage(db: Database.Database, table: string, unaudited: readonly string[] = []): void {
  const trigger = db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND tbl_name=? AND name=?").get(table, `audit_${table}_update`) as { sql: string } | undefined;
  expect(trigger, `${table}: UPDATE audit trigger missing`).toBeDefined();
  // This exact OR-of-distinct-column predicate preserves no-op suppression.
  // A future ALTER TABLE must reinstall the trigger in the same migration.
  const predicate = trigger?.sql.match(/\bWHEN\s+([\s\S]*?)\s+BEGIN\b/i)?.[1];
  expect(predicate, `${table}: UPDATE audit predicate missing`).toBeDefined();
  const actual = predicate!.trim().split(/\s+OR\s+/i).map(clause => clause.replace(/\s+/g, " ")).sort();
  const columns = db.prepare(`PRAGMA table_xinfo('${table}')`).all() as {name:string}[];
  const unknown = unaudited.filter(name => !columns.some(c => c.name === name));
  if (unknown.length) throw new Error(`${table}: unauditedColumns nennt unbekannte Spalte(n) ${unknown.join(", ")}`);
  const expected = columns.filter(({name}) => !unaudited.includes(name)).map(({name}) => `OLD."${name}" IS NOT NEW."${name}"`).sort();
  const missing = expected.filter(clause => !actual.includes(clause));
  expect(actual, `${table}: audit UPDATE must cover every persisted column except the declared exclusions; missing: ${missing.join(", ")}`).toEqual(expected);
}

describe("explicit audit coverage inventory", () => {
  for (const sourceKey of AUDIT_SOURCES) it(`${sourceKey}: every migrated and declared table has a deliberate decision`, async () => {
    const db = new Database(":memory:");
    try {
      // ⚠️ REGISTERED BEFORE migrate(), NOT AFTER (DRK-367). This used to read
      // "migration creation itself must remain usable by plain SQLite" — true
      // for DDL, and it stopped being true the moment a migration carried DML
      // against an audited table: lagerbuch's 0009 renames duplicate cupboard
      // names before it can add a unique index, and that UPDATE fires
      // audit_lagerorte_update like any other write. No assertion here ever
      // covered the plain-SQLite claim; it was setup, not a guard.
      //
      // Nothing in production applies migrations on a bare connection —
      // migrateAllModules() goes through openModuleDatabase(), which registers
      // these functions, and drizzle-kit is used for `generate` only, never
      // `migrate`. A path that skipped it would fail loudly at boot, not
      // silently.
      registerAuditFunctions(db);
      migrate(drizzle(db), { migrationsFolder: auditMigrationsFolder(sourceKey) });
      const alle = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table'").all() as {name:string; sql:string|null}[];
      // Virtuelle Tabellen (FTS5 im wiki) kennt Drizzle nicht; ihre Schattentabellen `<name>_data|idx|content|docsize|config`
      // gehören zu ihnen und brauchen keine eigene Entscheidung. Die virtuelle Tabelle selbst braucht eine: `excluded`.
      const virtuell = alle.filter(t => /^CREATE VIRTUAL TABLE/i.test(t.sql ?? "")).map(t => t.name);
      const schatten = (n: string) => virtuell.some(v => n.startsWith(`${v}_`) && /^(data|idx|content|docsize|config)$/.test(n.slice(v.length + 1)));
      const tables = alle.map(t=>t.name).filter(n=>!n.startsWith("sqlite_")&&!n.startsWith("__")&&n!=="audit_outbox"&&!schatten(n));
      const decisions: Record<string, AuditTableDecision> = AUDIT_TABLES[sourceKey];
      expect(tables.sort()).toEqual(Object.keys(decisions).sort());
      const schema = sourceKey === "konto" ? await import("../konto/_db/schema") : await import(`../../app/m/${sourceKey}/_db/schema.ts`);
      const declared = Object.values(schema).filter((t): t is SQLiteTable => is(t, SQLiteTable)).map(getTableName).filter(n=>n!=="audit_outbox");
      expect(declared.sort()).toEqual(tables.filter(n => !virtuell.includes(n)).sort());
      for (const v of virtuell) expect(decisions[v]?.mode, `${v}: virtuelle Tabelle muss excluded sein`).toBe("excluded");
      for (const [table, decision] of Object.entries(decisions)) {
        const triggers = db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name=? AND name GLOB 'audit_*'").all(table) as {name:string}[];
        if (decision.mode === "excluded") { expect(triggers).toHaveLength(0); expect(decision.reason.length).toBeGreaterThan(20); }
        else {
          expect(triggers.map(t=>t.name).sort()).toEqual(["create","update","delete"].map(a=>`audit_${table}_${a}`).sort());
          const pk = (db.prepare(`PRAGMA table_info('${table}')`).all() as {name:string;pk:number}[]).filter(c=>c.pk).sort((a,b)=>a.pk-b.pk).map(c=>c.name);
          expect([...decision.primaryKey]).toEqual(pk);
          if (decision.unauditedColumns) expect(decision.unauditedColumns.reason.length).toBeGreaterThan(20);
          assertUpdateColumnCoverage(db, table, decision.unauditedColumns?.columns);
        }
      }
    } finally { db.close(); }
  });
  it("rejects an added column until a migration updates the audit predicate", () => {
    const db = new Database(":memory:"); registerAuditFunctions(db);
    try {
      migrate(drizzle(db), { migrationsFolder: auditMigrationsFolder("portal") });
      assertUpdateColumnCoverage(db, "portal_einstellungen");
      db.exec("INSERT INTO portal_einstellungen(schluessel, wert) VALUES ('test', 'old')");
      db.exec("ALTER TABLE portal_einstellungen ADD COLUMN new_audit_field TEXT");
      db.exec("UPDATE portal_einstellungen SET new_audit_field='changed' WHERE schluessel='test'");
      expect(db.prepare("SELECT new_audit_field FROM portal_einstellungen WHERE schluessel='test'").get()).toEqual({new_audit_field:"changed"});
      expect(db.prepare("SELECT count(*) n FROM audit_outbox").get()).toEqual({n:1});
      expect(() => assertUpdateColumnCoverage(db, "portal_einstellungen")).toThrow("new_audit_field");
      const oldTrigger = db.prepare("SELECT sql FROM sqlite_master WHERE name='audit_portal_einstellungen_update'").get() as {sql:string};
      db.exec("DROP TRIGGER audit_portal_einstellungen_update");
      db.exec(oldTrigger.sql.replace("\nBEGIN", ' OR OLD."new_audit_field" IS NOT NEW."new_audit_field"\nBEGIN'));
      assertUpdateColumnCoverage(db, "portal_einstellungen");
      db.exec("UPDATE portal_einstellungen SET new_audit_field='covered' WHERE schluessel='test'");
      expect(db.prepare("SELECT count(*) n FROM audit_outbox").get()).toEqual({n:2});
      db.exec("UPDATE portal_einstellungen SET new_audit_field='covered' WHERE schluessel='test'");
      expect(db.prepare("SELECT count(*) n FROM audit_outbox").get()).toEqual({n:2});
    } finally { db.close(); }
  });
  it("rejects an unauditedColumns entry naming a column the table doesn't have", () => {
    const db = new Database(":memory:"); registerAuditFunctions(db);
    try {
      migrate(drizzle(db), { migrationsFolder: auditMigrationsFolder("portal") });
      expect(() => assertUpdateColumnCoverage(db, "portal_einstellungen", ["nicht_vorhanden"])).toThrow("nicht_vorhanden");
    } finally { db.close(); }
  });
  it("anonymous feedback carries neither contents nor inherited identity/correlation/reference", () => {
    const db = new Database(":memory:"); registerAuditFunctions(db);
    try {
      migrate(drizzle(db), { migrationsFolder: auditMigrationsFolder("feedback") });
      db.exec("INSERT INTO groups(id,name,slug,secret,created_at) VALUES(1,'Group','slug','BEARER',1); INSERT INTO evenings(id,group_id,date,created_at) VALUES(1,1,1,1); INSERT INTO surveys(id,evening_id,created_at) VALUES(1,1,1)");
      withAuditContext({actor:{kind:"user",id:"alice",name:"Alice"},correlationId:"00000000-0000-4000-8000-000000000000"},()=>{
        db.exec(`INSERT INTO responses(id,survey_id,answers,submitted_at) VALUES(1,1,'SECRET FEEDBACK',1)`);
        db.exec(`UPDATE responses SET answers='CHANGED SECRET' WHERE id=1`);
        db.exec("DELETE FROM responses WHERE id=1");
      });
      const rows = db.prepare("SELECT * FROM audit_outbox WHERE object_type='responses'").all() as {actor:string;object_ref:null;correlation_id:null}[];
      expect(rows).toHaveLength(3);
      for (const row of rows) { expect(JSON.parse(row.actor)).toEqual({kind:"anonymous"}); expect(row.object_ref).toBeNull(); expect(row.correlation_id).toBeNull(); }
      expect(JSON.stringify(db.prepare("SELECT * FROM audit_outbox").all())).not.toMatch(/SECRET|BEARER|alice|Alice/);
    } finally { db.close(); }
  });
});
