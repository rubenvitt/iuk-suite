/**
 * `pnpm demo:lagerbuch` — baut aus einer Sicherung der echten `lagerbuch.db` die
 * Übungsdatenbank für einen Dienstabend samt Bogen mit den Übungscodes.
 * Ablauf und Einbau auf dem Server: `docs/runbooks/lagerbuch-demo.md`.
 *
 * Die Quelle wird nur lesend geöffnet; gearbeitet wird auf der Kopie im Zielordner.
 */
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "@/app/m/lagerbuch/_db/schema";
import { MIGRATIONS_ORDNER } from "@/app/m/lagerbuch/_db/testdb";
import { demoBogenHtml } from "@/app/m/lagerbuch/_lib/demo/bogen";
import { entferneAndereEinheiten } from "@/app/m/lagerbuch/_lib/demo/aufraeumen";
import { bereiteDemoVor, type DemoErgebnis } from "@/app/m/lagerbuch/_lib/demo/vorbereiten";
import { falte } from "@/app/m/lagerbuch/_lib/suche";
import { openModuleDatabase } from "@/core/db";

const DB_NAME = "lagerbuch.db";
export const BOGEN_NAME = "dienstabend-codes.html";
const NEBENDATEIEN = ["", "-wal", "-shm"];

/** Kopiert quelle → <ziel>/lagerbuch.db, migriert, bereitet vor, schreibt <ziel>/dienstabend-codes.html. */
export async function setzeDemoAuf(o: {
  quelle: string; ziel: string; fahrzeug: string; namen: string[]; basis: string;
}): Promise<DemoErgebnis> {
  const quelle = resolve(o.quelle);
  const ziel = resolve(o.ziel);
  if (!existsSync(quelle)) throw new Error(`Die Quelle ${quelle} gibt es nicht.`);
  if (!relative(ziel, quelle).startsWith("..")) {
    throw new Error("Die Quelle liegt im Zielordner. Bitte die Sicherung an einen anderen Ort legen.");
  }
  mkdirSync(ziel, { recursive: true });
  const zielDb = join(ziel, DB_NAME);
  // Gebaut wird neben dem Ziel: scheitert der Lauf, bleibt eine vorhandene lagerbuch.db, wo sie ist.
  const neuDb = join(ziel, "lagerbuch.neu.db");
  const raeumeNeuDb = () => NEBENDATEIEN.forEach((n) => rmSync(neuDb + n, { force: true }));
  raeumeNeuDb();

  const lesend = new Database(quelle, { readonly: true, fileMustExist: true });
  try {
    // VACUUM INTO liest durch das WAL der Quelle und schreibt eine in sich vollständige Datei.
    lesend.exec(`VACUUM INTO '${neuDb.replace(/'/g, "''")}'`);
  } finally {
    lesend.close();
  }

  const sqlite = openModuleDatabase(neuDb);
  let ergebnis: DemoErgebnis;
  try {
    sqlite.function("lb_falte", { deterministic: true }, (v: string | null) => (v === null ? null : falte(v)));
    migrate(drizzle(sqlite), { migrationsFolder: MIGRATIONS_ORDNER });
    ergebnis = bereiteDemoVor(drizzle(sqlite, { schema }), { fahrzeug: o.fahrzeug, namen: o.namen });
    entferneAndereEinheiten(sqlite, ergebnis.teams.map((t) => t.fahrzeugId));
    sqlite.pragma("wal_checkpoint(TRUNCATE)");
    sqlite.close();
  } catch (e) {
    // Eine unvorbereitete Kopie trägt noch die echten, gültigen Codes. Sie bleibt nicht liegen.
    sqlite.close();
    raeumeNeuDb();
    throw e;
  }

  if (existsSync(zielDb)) {
    const stempel = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
    const beiseite = join(ziel, `lagerbuch.${stempel}.db`);
    if (existsSync(beiseite)) {
      raeumeNeuDb();
      throw new Error(`${beiseite} gibt es schon. Bitte gleich noch einmal starten.`);
    }
    // WAL und SHM ziehen mit um statt zu verschwinden: darin kann noch ein Stück des letzten Abends stehen.
    for (const n of NEBENDATEIEN) if (existsSync(zielDb + n)) renameSync(zielDb + n, beiseite + n);
  }
  renameSync(neuDb, zielDb);
  writeFileSync(join(ziel, BOGEN_NAME), await demoBogenHtml(ergebnis, o.basis));
  return ergebnis;
}

const AUFRUF =
  "Aufruf: pnpm demo:lagerbuch --quelle <datei> --ziel <ordner> --fahrzeug <id|kennung|name> --namen <a,b,c> --basis <https://host>";

async function main(argv: string[]): Promise<number> {
  let w: Record<string, string | undefined>;
  try {
    w = parseArgs({
      args: argv,
      options: {
        quelle: { type: "string" }, ziel: { type: "string" }, fahrzeug: { type: "string" },
        namen: { type: "string" }, basis: { type: "string" },
      },
    }).values;
  } catch {
    w = {};
  }
  if (!w.quelle || !w.ziel || !w.fahrzeug || !w.namen || !w.basis) {
    console.error(AUFRUF);
    return 1;
  }
  const basis = w.basis.replace(/\/+$/, "");
  const e = await setzeDemoAuf({
    quelle: w.quelle, ziel: w.ziel, fahrzeug: w.fahrzeug, namen: w.namen.split(","), basis,
  });
  console.log(`Vorbereitet aus „${e.original.name}“:`);
  for (const x of [...e.teams, ...e.orte]) console.log(`  ${x.name}: ${basis}/t/${x.code}`);
  console.log(`Datenbank: ${join(resolve(w.ziel), DB_NAME)}`);
  console.log(`Bogen:     ${join(resolve(w.ziel), BOGEN_NAME)}`);
  return 0;
}

if (process.argv[1]?.endsWith("demo-lagerbuch.ts")) {
  main(process.argv.slice(2)).then(
    (c) => process.exit(c),
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
