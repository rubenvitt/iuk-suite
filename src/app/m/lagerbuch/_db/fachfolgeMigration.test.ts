import { registerAuditFunctions } from "@/core/audit/context";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import {
  copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

/**
 * IDA-476 — `0036_lagerplatz_fachfolge.sql` gegen einen BEFÜLLTEN Fachplan: der Anfangswert von
 * `schritt` muss genau der bisher feste Rundgang sein, sonst sortiert sich beim Umstieg jeder Check
 * um. Derselbe Umweg wie in `geraetImmerPruefenMigration.test.ts`.
 */
const ORDNER = "src/app/m/lagerbuch/_db/migrations";
const ZIEL = "0036_lagerplatz_fachfolge";

type Journal = { version: string; dialect: string; entries: { tag: string }[] };

let aufraeumen: (() => void) | null = null;
afterEach(() => { aufraeumen?.(); aufraeumen = null; });

function standVorZiel(): Database.Database {
  const tmp = mkdtempSync(join(tmpdir(), "lagerbuch-fachfolge-"));
  const teilordner = join(tmp, "migrations");
  mkdirSync(join(teilordner, "meta"), { recursive: true });
  const journal = JSON.parse(readFileSync(join(ORDNER, "meta/_journal.json"), "utf8")) as Journal;
  const ziel = journal.entries.findIndex((e) => e.tag === ZIEL);
  expect(ziel).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, ziel);
  for (const e of journal.entries) copyFileSync(join(ORDNER, `${e.tag}.sql`), join(teilordner, `${e.tag}.sql`));
  writeFileSync(join(teilordner, "meta/_journal.json"), JSON.stringify(journal));
  const sqlite = new Database(join(tmp, "lagerbuch.db"));
  registerAuditFunctions(sqlite);
  sqlite.pragma("foreign_keys = ON");
  migrate(drizzle(sqlite), { migrationsFolder: teilordner });
  aufraeumen = () => { sqlite.close(); rmSync(tmp, { recursive: true, force: true }); };
  return sqlite;
}

const protokolle = (sqlite: Database.Database) =>
  (sqlite.prepare("select count(*) as n from audit_outbox where object_type = 'faecher' and action = 'update'")
    .get() as { n: number }).n;

describe("0036 — Anfangswert der freien Fachfolge", () => {
  it("schreibt je Plan den alten Rundgang, ohne Protokoll je Fach", () => {
    const sqlite = standVorZiel();
    sqlite.prepare("insert into fachplaene (id, name, created_at) values ('rtw', 'RTW', 1780000000), ('ktw', 'KTW', 1780000000)").run();
    const fach = sqlite.prepare("insert into faecher (id, fachplan_id, name, seite, reihenfolge) values (?, ?, ?, ?, ?)");
    fach.run("tragbar", "rtw", "Rucksack", "tragbar", 1);
    fach.run("r1", "rtw", "Rechts vorn", "rechts", 1);
    fach.run("innen", "rtw", "Schrank innen", "innen", 1);
    fach.run("l2", "rtw", "Links hinten", "links", 2);
    fach.run("r2", "rtw", "Rechts hinten", "rechts", 2);
    fach.run("heck", "rtw", "Heck", "heck", 1);
    fach.run("l1", "rtw", "Links vorn", "links", 1);
    fach.run("k1", "ktw", "Fach 1", "links", 1);
    const vorher = protokolle(sqlite);

    sqlite.exec(readFileSync(join(ORDNER, `${ZIEL}.sql`), "utf8"));

    const folge = (plan: string) => (sqlite.prepare("select id from faecher where fachplan_id = ? order by schritt")
      .all(plan) as { id: string }[]).map((z) => z.id);
    expect(folge("rtw")).toEqual(["l1", "l2", "heck", "r2", "r1", "innen", "tragbar"]);
    expect(sqlite.prepare("select schritt from faecher where id = 'k1'").get()).toEqual({ schritt: 1 });
    expect(protokolle(sqlite)).toBe(vorher);

    // Wer danach ordnet, steht im Protokoll (der neue Trigger kennt die Spalte).
    sqlite.prepare("update faecher set schritt = 9 where id = 'l1'").run();
    expect(protokolle(sqlite)).toBe(vorher + 1);
  });
});
