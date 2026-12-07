import { registerAuditFunctions } from "@/core/audit/context";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import {
  copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

/**
 * IDA-447 — `0032_geraet_immer_pruefen.sql` gegen eine BEFÜLLTE Datenbank. Die Zusage der Migration
 * („jedes heute angelegte Gerät wird Pflichtgerät, ein neues nicht“) hält erst mit Geräten darin.
 * Derselbe Umweg wie in `fachVerfallMigration.test.ts`: alles vor 0032 migrieren, Altstand einlegen,
 * DANN 0032 abspielen.
 */
const ORDNER = "src/app/m/lagerbuch/_db/migrations";
const ZIEL = "0032_geraet_immer_pruefen";

type Journal = { version: string; dialect: string; entries: { tag: string }[] };

let aufraeumen: (() => void) | null = null;
afterEach(() => { aufraeumen?.(); aufraeumen = null; });

function standVorZiel(): Database.Database {
  const tmp = mkdtempSync(join(tmpdir(), "lagerbuch-immerpruefen-"));
  const teilordner = join(tmp, "migrations");
  mkdirSync(join(teilordner, "meta"), { recursive: true });
  const journal = JSON.parse(readFileSync(join(ORDNER, "meta/_journal.json"), "utf8")) as Journal;
  const ziel = journal.entries.findIndex((e) => e.tag === ZIEL);
  expect(ziel).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, ziel);
  for (const e of journal.entries) {
    copyFileSync(join(ORDNER, `${e.tag}.sql`), join(teilordner, `${e.tag}.sql`));
  }
  expect(readdirSync(teilordner).filter((f) => f.endsWith(".sql"))).toHaveLength(ziel);
  writeFileSync(join(teilordner, "meta/_journal.json"), JSON.stringify(journal));

  const sqlite = new Database(join(tmp, "lagerbuch.db"));
  registerAuditFunctions(sqlite);
  sqlite.pragma("foreign_keys = ON");
  migrate(drizzle(sqlite), { migrationsFolder: teilordner });
  aufraeumen = () => { sqlite.close(); rmSync(tmp, { recursive: true, force: true }); };
  return sqlite;
}

const JETZT = 1_780_000_000;

function legeGeraet(sqlite: Database.Database, id: string, aktiv = true): void {
  sqlite.prepare(
    "insert into geraete (id, typ, name, lagerort_id, aktiv, created_at) values (?, 'medizin', ?, 'rtw', ?, ?)",
  ).run(id, `Gerät ${id}`, aktiv ? 1 : 0, JETZT);
}

const pflicht = (sqlite: Database.Database, id: string) =>
  (sqlite.prepare("select immer_pruefen as p from geraete where id = ?").get(id) as { p: number }).p;

const protokolle = (sqlite: Database.Database) =>
  (sqlite.prepare("select count(*) as n from audit_outbox where object_type = 'geraete' and action = 'update'")
    .get() as { n: number }).n;

describe("0032 — Pflichtgeräte im Kurzcheck", () => {
  it("macht JEDES bestehende Gerät zum Pflichtgerät, auch ein stillgelegtes", () => {
    const sqlite = standVorZiel();
    sqlite.prepare(
      "insert into lagerorte (id, name, typ, aktiv, parent_id, sortierung) values ('rtw', 'RTW 1', 'fahrzeug', 1, NULL, 0)",
    ).run();
    legeGeraet(sqlite, "aed");
    legeGeraet(sqlite, "lampe");
    legeGeraet(sqlite, "alt", false);
    const vorher = protokolle(sqlite);

    sqlite.exec(readFileSync(join(ORDNER, `${ZIEL}.sql`), "utf8"));

    expect([pflicht(sqlite, "aed"), pflicht(sqlite, "lampe"), pflicht(sqlite, "alt")]).toEqual([1, 1, 1]);
    // Der Backfill ist eine Migration, keine Änderung eines Menschen: kein Protokoll je Gerät.
    expect(protokolle(sqlite)).toBe(vorher);

    // Ein NEUES Gerät ist kein Pflichtgerät …
    legeGeraet(sqlite, "neu");
    expect(pflicht(sqlite, "neu")).toBe(0);
    // … und wer den Schalter danach umlegt, steht im Protokoll (der neue Trigger kennt die Spalte).
    sqlite.prepare("update geraete set immer_pruefen = 0 where id = 'lampe'").run();
    expect(protokolle(sqlite)).toBe(vorher + 1);
  });
});
