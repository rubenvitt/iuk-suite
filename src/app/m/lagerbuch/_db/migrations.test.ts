import { registerAuditFunctions } from "@/core/audit/context";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as schema from "./schema";

const ORDNER = "src/app/m/lagerbuch/_db/migrations";
/** Die eingecheckte Herkunftskopie — liegt NEBEN `migrations/`, nie darin: der
 *  Migrator darf sie nicht einlesen. Siehe `_db/herkunft/README.md`. */
const HERKUNFT = "src/app/m/lagerbuch/_db/herkunft/0001_append_only.ca04eb1.sql";
/** Das Alt-Repo, eingefroren auf ca04eb1. Liegt nur im Arbeitsbaum, nicht in der CI. */
const ALT_REPO = "../lagerbuch/drizzle/0001_append_only.sql";

/**
 * „Das Schema ist das, was §4 behauptet." Wer ein Migrationsverzeichnis kopiert, hat
 * das Alt-Schema per Definition; wer es REGENERIERT, behauptet es. Diese Datei loest
 * die Behauptung dauerhaft ein; der einmalige Schema-Diff gegen die Alt-App (T14)
 * loest sie fuer den Zeitpunkt des Ports ein.
 *
 * Gegen eine temporaere DATEI-DB, nicht :memory: — und BEWUSST OHNE `migrierteTestDb`
 * aus testdb.ts: dieser Test prueft den Migrationslauf selbst und darf ihn nicht
 * hinter einem Helfer verstecken.
 */
let tmp: string;
let sqlite: Database.Database;
let db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), "lagerbuch-migrations-"));
  sqlite = new Database(join(tmp, "lagerbuch.db"));
  registerAuditFunctions(sqlite);
  // `foreign_keys` ist eine VERBINDUNGS-Eigenschaft und in SQLite standardmaessig AUS.
  // Ohne diese Zeile waeren alle FK-Zusagen unten gruen, ohne zu gelten.
  sqlite.pragma("foreign_keys = ON");
  migrate(drizzle(sqlite), { migrationsFolder: ORDNER });
  db = drizzle(sqlite, { schema });
});

afterAll(() => {
  sqlite.close();
  rmSync(tmp, { recursive: true, force: true });
});

/** `pk` steht in derselben PRAGMA-Zeile und wird MITGEPRUEFT: es ist die einzige
 *  Spalte hier, die den PRIMARY KEY sichtbar macht. `notnull: 1` kommt aus dem
 *  separaten `NOT NULL` und bliebe stehen, verloere die Tabelle ihren Schluessel —
 *  ohne `pk` waere ein weggefallener PRIMARY KEY auf 15 von 16 Tabellen gruen. */
type SpalteInfo = {
  name: string; type: string; notnull: number; dflt_value: string | null; pk: number;
};
type IndexInfo = { name: string; unique: number; origin: string };

const spalten = (tabelle: string) =>
  sqlite.prepare(`PRAGMA table_info(${tabelle})`).all() as SpalteInfo[];

/** Alle Indizes AUSSER den PK-Autoindizes (`sqlite_autoindex_*`, origin "pk").
 *  Die drei UNIQUE-Indizes tokens_code_unique, geraete_barcode_unique und
 *  bz_geraete_barcode_unique GEHOEREN dazu — drizzle-kit emittiert sie als eigene
 *  `CREATE UNIQUE INDEX`-Anweisungen (origin "c"), nicht als Spaltenconstraint. */
const indizes = (tabelle: string) =>
  (sqlite.prepare(`PRAGMA index_list(${tabelle})`).all() as IndexInfo[])
    .filter((i) => i.origin !== "pk")
    .map((i) => i.name)
    .sort();

const TABELLEN: Record<
  string,
  // `pk` ist die POSITION im Primaerschluessel, nicht ein Merker: ein
  // zusammengesetzter Schluessel zaehlt 1, 2 (`ausgeblendete_kategorien`).
  { name: string; typ: string; notnull: 0 | 1; dflt: string | null; pk: 0 | 1 | 2 }[]
> = {
  lagerorte: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "name", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "kennung", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "aktiv", typ: "integer", notnull: 1, dflt: "true", pk: 0 },
    { name: "template_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "parent_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "zugangshinweis", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "sortierung", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
    /* DRK-309. NULLABLE OHNE DEFAULT, und beides ist die Aussage: `null` heisst
     * „noch nicht zugeordnet" (Migration 0010 backfillt bewusst nicht), ein
     * Default machte aus jeder Altzeile eine Behauptung. Die PFLICHT fuer neue
     * Einheiten steht im Eingangsvalidator, nicht hier. */
    { name: "einheitenart", typ: "text", notnull: 0, dflt: null, pk: 0 },
    /* IDA-258: das Stammfahrzeug der Fahrzeugverwaltung, nur bei Fahrzeugen. */
    { name: "stamm_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    /* 0031, IDA-441: der Fachplan der Einheit; `null` = keiner zugewiesen. */
    { name: "fachplan_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    /* 0035, IDA-450: das Lager, aus dem die Einheit nachgefüllt wird; `null` = Handlager. */
    { name: "versorgungslager_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
  ],
  // 0035, IDA-450 — Fach, Mindestmenge und „bestellt" je Lager außer dem Handlager.
  lager_artikel: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "lager_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "artikel_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "fach", typ: "text", notnull: 1, dflt: "''", pk: 0 },
    { name: "mindestbestand", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
    { name: "bestellt_at", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    /* 0036, IDA-476: Stammplatz (Schrank, Ebene; Fach steht schon da) und Nachfüllplatz. */
    { name: "schrank_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "ebene", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "nachfuell_schrank_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "nachfuell_ebene", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "nachfuell_fach", typ: "text", notnull: 0, dflt: null, pk: 0 },
  ],
  // 0031, IDA-441 — Fachplan je Fahrzeugtyp und seine Fächer mit Lage.
  fachplaene: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "name", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "created_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    /* 0037, IDA-484: eigener Plan genau einer Einheit. */
    { name: "einheit_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    /* 0038, IDA-484: die Zeichnung unter der Lagekarte. */
    { name: "umriss", typ: "text", notnull: 1, dflt: "'lang'", pk: 0 },
  ],
  faecher: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "fachplan_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "name", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "seite", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "reihenfolge", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    /* 0036, IDA-476: die Stelle im Laufweg, frei geordnet. */
    { name: "schritt", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
    /* 0038, IDA-484: der Kasten des Fachs auf der Lagekarte. */
    { name: "x", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "y", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "breite", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "hoehe", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    /* 0040, IDA-540: die Tasche und ihre Fächer. */
    { name: "umriss", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "tasche_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
  ],
  fahrzeug_templates: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "name", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "aktiv", typ: "integer", notnull: 1, dflt: "true", pk: 0 },
    { name: "created_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    /* 0039, IDA-538: der Fachplan der Vorlage. */
    { name: "fachplan_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
  ],
  template_positionen: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "template_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "fach_label", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "sort", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
    { name: "artikel_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "soll", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "immer_zaehlen", typ: "integer", notnull: 1, dflt: "false", pk: 0 },   // 0019, IDA-223
    { name: "soll_max", typ: "integer", notnull: 0, dflt: null, pk: 0 },   // 0020, IDA-247
  ],
  artikel: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "name", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "einheit", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "fach", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "mindestbestand", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
    { name: "aktiv", typ: "integer", notnull: 1, dflt: "true", pk: 0 },
    { name: "bestellt_at", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "created_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "kategorie", typ: "text", notnull: 0, dflt: null, pk: 0 },   // 0005, DRK-294
    { name: "packung_einheit", typ: "text", notnull: 0, dflt: null, pk: 0 },   // 0034, IDA-445
    { name: "packung_menge", typ: "integer", notnull: 0, dflt: null, pk: 0 },   // 0034, IDA-445
    /* 0036, IDA-476: Stammplatz (Schrank, Ebene; Fach steht schon da) und Nachfüllplatz. */
    { name: "schrank_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "ebene", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "nachfuell_schrank_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "nachfuell_ebene", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "nachfuell_fach", typ: "text", notnull: 0, dflt: null, pk: 0 },
  ],
  chargen: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "artikel_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "chargen_nr", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "verfall", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "created_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
  ],
  soll_positionen: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "fahrzeug_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "fach_label", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "sort", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
    { name: "artikel_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "soll", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "template_position_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "ueberschrieben", typ: "integer", notnull: 1, dflt: "false", pk: 0 },
    { name: "entfernt", typ: "integer", notnull: 1, dflt: "false", pk: 0 },
    { name: "immer_zaehlen", typ: "integer", notnull: 1, dflt: "false", pk: 0 },   // 0019, IDA-223
    { name: "soll_max", typ: "integer", notnull: 0, dflt: null, pk: 0 },   // 0020, IDA-247
  ],
  buchungen: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "ts", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "artikel_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "charge_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "lagerort_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "menge", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "referenz", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "kommentar", typ: "text", notnull: 0, dflt: null, pk: 0 },
  ],
  checks: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "fahrzeug_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "started_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "completed_at", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "ergebnis", typ: "text", notnull: 0, dflt: null, pk: 0 },
  ],
  lagerort_verfall: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "lagerort_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "artikel_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "verfall", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "erfasst_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    // DRK-377, Migration 0014. `dflt` ist "0" und nicht null: `ALTER TABLE ADD
    // COLUMN` mit NOT NULL VERLANGT einen Default, und 0 ist zugleich die
    // fachlich richtige Vorgabe fuer Bestandszeilen — eine 1 waere eine
    // Behauptung ueber Material, das vor dieser Aenderung gegangen ist.
    { name: "verwaist", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
  ],
  // 0028, IDA-412 — der Verfall je Fach, das Detail unter `lagerort_verfall`.
  fach_verfall: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "soll_position_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "verfall", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "erfasst_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
  ],
  bz_geraete: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "barcode", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "name", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "lagerort_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "streifen_lot", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "level1_label", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "level1_min", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "level1_max", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "level2_label", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "level2_min", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "level2_max", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "aktiv", typ: "integer", notnull: 1, dflt: "true", pk: 0 },
    { name: "created_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    // DRK-311: der Aufmerksamkeitshinweis. Beide Spalten sind NULLBAR ohne
    // Default — der Text IST der Zustand, und „kein Text" heisst „keine
    // Beachtung". Ein Default machte aus jeder Altzeile eine Behauptung.
    { name: "beachtung_hinweis", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "beachtung_seit", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "fach_label", typ: "text", notnull: 0, dflt: null, pk: 0 },   // 0030, IDA-433
    { name: "hiorg_id", typ: "text", notnull: 0, dflt: null, pk: 0 },   // 0040, IDA-541
  ],
  bz_kontrollen: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "geraet_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "ts", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "level1_wert", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "level1_im_bereich", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "level2_wert", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "level2_im_bereich", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "kompresse_verfall", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "sticks", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
    { name: "lanzetten", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
    { name: "batterie_gewechselt", typ: "integer", notnull: 1, dflt: "false", pk: 0 },
    { name: "kommentar", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "bestanden", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "ref_snapshot", typ: "text", notnull: 0, dflt: null, pk: 0 },
    // 0025, IDA-379 — der Storno-Vermerk. Beide NULLBAR ohne Default: „nicht
    // storniert" ist der Normalfall jeder Alt- und Neuzeile.
    { name: "storniert_at", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "storniert_von", typ: "text", notnull: 0, dflt: null, pk: 0 },
  ],
  o2_flaschen: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "name", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "lagerort_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "groesse_liter", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "nennfuelldruck_bar", typ: "integer", notnull: 1, dflt: "200", pk: 0 },
    { name: "aktiv", typ: "integer", notnull: 1, dflt: "true", pk: 0 },
    { name: "created_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    // DRK-308, per ALTER TABLE angehaengt — deshalb steht die Spalte HINTER
    // `created_at` und nicht dort, wo `schema.ts` sie fuehrt. Die Vorbelegung 25
    // ist das Verhalten vor DRK-308; ohne sie waere jede Altzeile NULL und die
    // Ampel fiele fuer den gesamten Bestand aus.
    { name: "wechsel_ab_prozent", typ: "integer", notnull: 1, dflt: "25", pk: 0 },
    { name: "fach_label", typ: "text", notnull: 0, dflt: null, pk: 0 },   // 0031, IDA-441
    { name: "verfall", typ: "text", notnull: 0, dflt: null, pk: 0 },   // 0033, IDA-448
  ],
  o2_messungen: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "flasche_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "ts", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "druck_bar", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "kommentar", typ: "text", notnull: 0, dflt: null, pk: 0 },
  ],
  geraete: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "barcode", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "name", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "lagerort_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "anmerkung", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "mtk_faellig", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "beschreibung", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "ablaufdatum", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "aktiv", typ: "integer", notnull: 1, dflt: "true", pk: 0 },
    { name: "created_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "selbsttest", typ: "integer", notnull: 1, dflt: "false", pk: 0 },   // 0027, IDA-411
    { name: "fach_label", typ: "text", notnull: 0, dflt: null, pk: 0 },   // 0031, IDA-441
    { name: "immer_pruefen", typ: "integer", notnull: 1, dflt: "false", pk: 0 },   // 0032, IDA-447
    { name: "hiorg_id", typ: "text", notnull: 0, dflt: null, pk: 0 },   // 0040, IDA-541
  ],
  tokens: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "code", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "label", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "scope_lagerort_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "ziel_typ", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "ziel_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "aktiv", typ: "integer", notnull: 1, dflt: "true", pk: 0 },
    { name: "created_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "created_by", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "last_used_at", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    // DRK-406 — der Ort, dem der Code gehoert. NULLBAR, und das ist der
    // Altbestand: jedes von Hand angelegte Kaertchen bleibt hier leer.
    { name: "ort_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    // DRK-406 — seit wann dieser Code verbrannt ist. Sie UEBERLEBT den Verlust
    // der `ort_id` beim Loeschen einer Einheit und ist genau deshalb da: ohne
    // sie saehe ein ersetzter Code danach aus wie Altbestand — und der darf
    // reaktiviert werden.
    { name: "ersetzt_am", typ: "integer", notnull: 0, dflt: null, pk: 0 },
  ],
  users: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "name", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "email", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "last_login_at", typ: "integer", notnull: 0, dflt: null, pk: 0 },
  ],
  // 0005, DRK-294 — die siebzehnte, und die erste ohne Vorbild im Alt-Repo.
  ausgeblendete_kategorien: [
    { name: "user_id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "kategorie", typ: "text", notnull: 1, dflt: null, pk: 2 },
  ],
  // 0006, DRK-299 — Inventurlaeufe.
  inventuren: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "ts", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "kommentar", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "umfang", typ: "text", notnull: 0, dflt: null, pk: 0 },
    // 0024, IDA-379 — wie weit die Zaehlung im Umfang kam; NULL bei Altlaeufen.
    { name: "erfasst", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "gesamt", typ: "integer", notnull: 0, dflt: null, pk: 0 },
  ],
  // 0006, DRK-299 — Positionen eines Inventurlaufs.
  inventur_positionen: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "inventur_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "artikel_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "charge_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "erwartet", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "gezaehlt", typ: "integer", notnull: 1, dflt: null, pk: 0 },
  ],
  // 0017, IDA-222 — Plomben einer Einheit. `nummer`/`gesetzt_at` sind der
  // Ist-Zustand; nullbar, weil eine neu angelegte Plombe noch nie gesetzt wurde.
  plomben: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "lagerort_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "bezeichnung", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "fach_label", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "nummer", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "gesetzt_at", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "aktiv", typ: "integer", notnull: 1, dflt: "true", pk: 0 },
    { name: "sortierung", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
    { name: "created_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
  ],
  // 0023, IDA-298 — gemeldete Mängel. `punkte` ist JSON-Text, `fotos` die Anzahl der Bilder.
  maengel: [
    { name: "id", typ: "text", notnull: 1, dflt: null, pk: 1 },
    { name: "lagerort_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "punkte", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "beschreibung", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "melder_name", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "quelle_typ", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "quelle_id", typ: "text", notnull: 1, dflt: null, pk: 0 },
    { name: "fotos", typ: "integer", notnull: 1, dflt: "0", pk: 0 },
    { name: "created_at", typ: "integer", notnull: 1, dflt: null, pk: 0 },
    { name: "gemeldet_at", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "erledigt_at", typ: "integer", notnull: 0, dflt: null, pk: 0 },
    { name: "erledigt_von", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "erledigt_vermerk", typ: "text", notnull: 0, dflt: null, pk: 0 },
    // 0026, IDA-377 — das Gerät und der Check, wenn der Fahrzeug-Check den Mangel angelegt hat.
    { name: "geraet_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
    { name: "check_id", typ: "text", notnull: 0, dflt: null, pk: 0 },
  ],
};

describe("24 Tabellen, Spalte fuer Spalte", () => {
  it("es sind genau 24 und keine mehr", () => {
    const namen = (sqlite.prepare(
      `select name from sqlite_master where type='table'
         and name not like 'sqlite_%' and name not like '__drizzle%' and name != 'audit_outbox' order by name`,
    ).all() as { name: string }[]).map((r) => r.name);
    expect(namen.sort()).toEqual(Object.keys(TABELLEN).sort());
  });

  it.each(Object.entries(TABELLEN))("%s", (tabelle, erwartet) => {
    const ist = spalten(tabelle).map((s) => ({
      name: s.name, typ: s.type.toLowerCase(), notnull: s.notnull as 0 | 1, dflt: s.dflt_value,
      pk: s.pk as 0 | 1 | 2,
    }));
    expect(ist).toEqual(erwartet);
  });
});

const INDIZES: Record<string, string[]> = {
  lagerorte: ["idx_lagerorte_name_je_parent", "idx_lagerorte_parent", "idx_lagerorte_stamm"],
  fahrzeug_templates: [],
  template_positionen: ["idx_template_pos_template"],
  artikel: [],
  chargen: ["idx_chargen_artikel_verfall"],
  soll_positionen: ["idx_soll_fahrzeug"],
  buchungen: [
    "idx_buchungen_artikel",
    "idx_buchungen_artikel_lagerort_charge",   // neu, S3
    "idx_buchungen_charge",
    "idx_buchungen_lagerort_artikel",          // neu, S3
    "idx_buchungen_ts",
    "idx_buchungen_ts_id",                     // neu, S3
  ],
  checks: ["idx_checks_fahrzeug_completed"],   // neu, S3 — checks hatte KEINEN Index
  lagerort_verfall: ["idx_lagerort_verfall_ort_artikel"],
  fach_verfall: ["idx_fach_verfall_position"],   // 0028, IDA-412
  fachplaene: ["idx_fachplaene_einheit", "idx_fachplaene_name"],   // 0031, IDA-441; 0037, IDA-484
  faecher: ["idx_faecher_name_je_plan"],   // 0031, IDA-441
  lager_artikel: ["idx_lager_artikel_lager_artikel"],   // 0035, IDA-450
  bz_geraete: ["bz_geraete_barcode_unique", "idx_bz_geraete_lagerort"],
  bz_kontrollen: ["idx_bz_kontrollen_geraet_ts"],
  o2_flaschen: ["idx_o2_flaschen_lagerort"],
  o2_messungen: ["idx_o2_messungen_flasche_ts"],
  geraete: ["geraete_barcode_unique", "idx_geraete_lagerort"],
  // DRK-406: der zweite Index ist TEILWEISE — „genau ein AKTIVER Code je Ort".
  tokens: ["idx_tokens_ort_aktiv", "tokens_code_unique"],
  users: [],
  ausgeblendete_kategorien: [],
  inventuren: [],
  inventur_positionen: ["idx_inventur_positionen_lauf"],
  plomben: ["idx_plomben_lagerort"],
  maengel: ["idx_maengel_geraet", "idx_maengel_lagerort", "idx_maengel_offen"],
};

describe("Indizes — alle bestehenden bleiben, vier kommen dazu", () => {
  it.each(Object.entries(INDIZES))("%s", (tabelle, erwartet) => {
    expect(indizes(tabelle)).toEqual([...erwartet].sort());
  });

  it("idx_lagerort_verfall_ort_artikel ist UNIQUE", () => {
    const l = sqlite.prepare("PRAGMA index_list(lagerort_verfall)").all() as IndexInfo[];
    expect(l.find((i) => i.name === "idx_lagerort_verfall_ort_artikel")?.unique).toBe(1);
  });

  it("idx_lagerorte_name_je_parent ist UNIQUE, TEILWEISE und faltet den Namen", () => {
    // Drei Eigenschaften, drei Ausfaelle: ohne UNIQUE ist es nur ein Lesepfad;
    // ohne `WHERE parent_id IS NOT NULL` waere es eine Zusage ueber
    // Fahrzeugnamen, die niemand getroffen hat; ohne `lower(trim(...))` stuenden
    // „Schrank 1" und „schrank 1 " weiter nebeneinander. PRAGMA index_list
    // kennt keine Bedingung und keinen Ausdruck — dafuer gibt es nur das SQL.
    const l = sqlite.prepare("PRAGMA index_list(lagerorte)").all() as IndexInfo[];
    expect(l.find((i) => i.name === "idx_lagerorte_name_je_parent")?.unique).toBe(1);

    const ddl = (sqlite.prepare(
      "select sql from sqlite_master where type='index' and name=?",
    ).get("idx_lagerorte_name_je_parent") as { sql: string }).sql;
    expect(ddl).toMatch(/lower\(trim\(`?name`?\)\)/i);
    expect(ddl).toMatch(/where\s+`?parent_id`?\s+is\s+not\s+null/i);
  });

  it("die vier neuen Indizes tragen genau die Spalten aus S3", () => {
    const sp = (name: string) =>
      (sqlite.prepare(`PRAGMA index_info(${name})`).all() as { name: string }[]).map((r) => r.name);
    expect(sp("idx_buchungen_ts_id")).toEqual(["ts", "id"]);
    expect(sp("idx_buchungen_lagerort_artikel")).toEqual(["lagerort_id", "artikel_id"]);
    expect(sp("idx_buchungen_artikel_lagerort_charge"))
      .toEqual(["artikel_id", "lagerort_id", "charge_id"]);
    expect(sp("idx_checks_fahrzeug_completed")).toEqual(["fahrzeug_id", "completed_at"]);
  });
});

describe("Zeitstempel-Einheit — der EINZIGE Test, der die 1000er-Falle sehen kann", () => {
  it("legt UNIX-SEKUNDEN ab: zehn Stellen, nicht dreizehn", () => {
    // Jede Pruefung, die ueber mode: "timestamp" schreibt UND liest, ist gegen die
    // Falle blind — beide Richtungen fahren dieselbe Umrechnung. Deshalb wird hier
    // der ROHE Spaltenwert gelesen.
    const jetzt = new Date(1770000000789);   // 789 ms, damit das Abschneiden sichtbar wird
    db.insert(schema.artikel).values({
      id: "ts-probe", name: "Mullbinde", einheit: "Stk.", fach: "A2",
      mindestbestand: 10, createdAt: jetzt,
    }).run();

    const roh = sqlite.prepare("select created_at from artikel where id = 'ts-probe'")
      .get() as { created_at: number };
    expect(roh.created_at).toBe(1770000000);
    expect(String(roh.created_at)).toHaveLength(10);

    // Gegenprobe: der Rueckweg multipliziert wieder auf Millisekunden.
    const zurueck = db.select().from(schema.artikel).all().find((a) => a.id === "ts-probe");
    expect(zurueck?.createdAt?.getTime()).toBe(1770000000000);
  });
});

describe("die Handlager-Zeile ist eine MIGRATIONSZEILE (S4)", () => {
  it("existiert nach der Migration, ohne Seed", () => {
    const z = sqlite.prepare("select id, name, typ, aktiv, template_id from lagerorte where id = 'handlager'")
      .get() as { id: string; name: string; typ: string; aktiv: number; template_id: string | null };
    expect(z).toEqual({ id: "handlager", name: "Handlager", typ: "lager", aktiv: 1, template_id: null });
  });

  it("0003 ist idempotent — ein zweiter Lauf legt keine zweite Zeile an", () => {
    // ABGESPIELT, NICHT ABGETIPPT: ein hier hingeschriebenes `INSERT OR IGNORE`
    // wuerde SQLite-Semantik und die Eindeutigkeit von lagerorte.id messen, aber
    // NICHT die Eigenschaft der Migration — ersetzte jemand in 0003 das
    // `INSERT OR IGNORE` durch ein nacktes `INSERT`, bliebe die Zusicherung gruen.
    // Genau das ist der Cutover-Fall: 0003 laeuft dort gegen eine BEREITS
    // VORHANDENE handlager-Zeile, ein nacktes INSERT braeche mit `UNIQUE
    // constraint failed`, und `migrateAllModules()` risse die ganze Suite mit.
    // `exec` vertraegt die `--`-Kommentarzeilen; ein Statement-Splitter entfaellt.
    sqlite.exec(readFileSync(join(ORDNER, "0003_handlager.sql"), "utf8"));
    const n = sqlite.prepare("select count(*) c from lagerorte where id = 'handlager'")
      .get() as { c: number };
    expect(n.c).toBe(1);
  });
});

describe("foreign_keys beisst wirklich", () => {
  it("ein Insert in buchungen mit erfundener artikel_id wirft", () => {
    // Ohne `pragma foreign_keys = ON` waere die ganze Datei gruen, ohne etwas zu pruefen.
    expect(() => sqlite.prepare(
      `insert into buchungen (id, ts, typ, artikel_id, charge_id, lagerort_id, menge, quelle_typ, quelle_id)
       values ('fk-probe', 1770000000, 'zugang', 'gibt-es-nicht', 'auch-nicht', 'handlager', 1, 'system', 'test')`,
    ).run()).toThrow(/FOREIGN KEY constraint failed/);
  });
});

describe("meta/_journal.json — die Eigenschaft, an der ein stiller Migrationsfehler haengt", () => {
  const journal = JSON.parse(readFileSync(join(ORDNER, "meta/_journal.json"), "utf8")) as {
    entries: { idx: number; when: number; tag: string }[];
  };

  it("fuehrt zweiundvierzig Eintraege in aufsteigender idx-Reihenfolge", () => {
    expect(journal.entries.map((e) => e.idx))
      .toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41]);
  });

  it("`when` ist STRENG monoton", () => {
    // Ein nachtraeglich eingeschobener kleinerer `when` wird NIE ausgefuehrt — der
    // Migrator vergleicht nur `created_at` der letzten Zeile gegen `folderMillis`
    // und liest den gespeicherten Hash nie zurueck (1:1-Pflicht 9). Der Ausfall ist
    // still: Produktion und frische Dev-DB divergieren, beide gruen.
    const w = journal.entries.map((e) => e.when);
    for (let i = 1; i < w.length; i++) expect(w[i]).toBeGreaterThan(w[i - 1]);
  });

  it("jeder `tag` hat eine Datei, und die handgeschriebenen heissen wie erwartet", () => {
    for (const e of journal.entries) {
      expect(() => readFileSync(join(ORDNER, `${e.tag}.sql`), "utf8")).not.toThrow();
    }
    expect(journal.entries.map((e) => e.tag).slice(1))
      .toEqual([
        "0001_append_only", "0002_bz_kontrollen_append_only", "0003_handlager", "0004_audit_outbox",
        "0005_artikel_kategorie", "0006_inventuren", "0007_o2_wechsel_grenze",
        "0008_lagerorte_hierarchie", "0009_lagerorte_name_eindeutig",
        "0010_einheitenart", "0011_bz_beachtung",
        // ⚠️ DRK-314 KAM ALS 0011 UND WURDE BEIM MERGE ZUR 0012: DRK-311 war
        // vorher auf `main` und liegt damit schon in Datenbanken. Eine zweite
        // 0011 haette denselben `idx` zweimal vergeben — und die Kette der
        // Migrationen ist die einzige Stelle, an der eine Nummer wirklich
        // eindeutig sein MUSS.
        "0012_entnahmebox",
        "0013_box_verfall_nachtrag",
        "0014_lagerort_verfall_verwaist",
        // ⚠️ DRK-406 KAM ALS 0013 UND WURDE BEIM MERGE ZUR 0015 — derselbe
        // Fall wie DRK-314 zwei Zeilen darueber, und aus demselben Grund: die
        // beiden Nummern lagen vorher auf `main` und damit schon in
        // Datenbanken. Eine zweite 0013 haette denselben `idx` zweimal
        // vergeben, und die Kette der Migrationen ist die einzige Stelle, an
        // der eine Nummer wirklich eindeutig sein MUSS.
        "0015_ortscodes",
        "0016_ortscode_ersetzt",
        "0017_plomben",
        "0018_demo_einstellung",
        "0019_immer_zaehlen",
        "0020_soll_bereich",
        "0021_demo_einstellung_entfernen",
        "0022_stamm_id",
        "0023_maengel",
        "0024_inventur_abdeckung",
        "0025_bz_kontrolle_storno",
        "0026_maengel_geraet",
        "0027_geraet_selbsttest",
        "0028_fach_verfall",
        "0029_fach_verfall_audit_gebuendelt",
        "0030_bz_fach",
        "0031_fachplaene",
        "0032_geraet_immer_pruefen",
        "0033_o2_verfall",
        "0034_artikel_packung",
        "0035_bundlager",
        "0036_lagerplatz_fachfolge",
        "0037_eigener_fachplan",
        "0038_grundriss",
        "0039_vorlage_fachplan",
        "0040_hiorg_id",
        "0041_taschen",
      ]);
  });

  it("und die GEGENRICHTUNG: keine .sql ohne Journaleintrag", () => {
    // Die Zusicherung darueber prueft nur Journal → Datei. Eine verwaiste
    // `0004_*.sql`, die im Journal FEHLT, wird vom Migrator stillschweigend
    // ignoriert — sie sieht eingecheckt aus und laeuft nie. Gezaehlt wird gegen
    // die Zahl der Journaleintraege, nicht gegen eine feste 4: dann traegt die
    // Zusicherung auch noch, wenn ein spaeterer Teil eine fuenfte Migration bringt.
    const dateien = readdirSync(ORDNER).filter((f) => f.endsWith(".sql"));
    expect(dateien).toHaveLength(journal.entries.length);
  });

  // ZWEI ZUSICHERUNGEN STATT EINER, weil die eine Kette zwei Glieder hat und nur das
  // erste ueberall haengt: die CI checkt ausschliesslich dieses Repo aus, ein Lesen
  // aus `../lagerbuch/` waere dort rot. Deshalb traegt in der CI die Gleichheit gegen
  // die eingecheckte Herkunftskopie; die Echtheit der Kopie selbst belegt die zweite,
  // die ohne Alt-Repo uebersprungen wird statt fehlzuschlagen.
  it("0001 ist WOERTLICH die eingecheckte Herkunftskopie aus lagerbuch@ca04eb1", () => {
    // Die Behauptung „0001 ist woertlich die Alt-Datei" ist nur deshalb woertlich
    // pruefbar, weil die zwei neuen Trigger in einer EIGENEN Datei stehen.
    const neu = readFileSync(join(ORDNER, "0001_append_only.sql"), "utf8");
    const beleg = readFileSync(HERKUNFT, "utf8");
    expect(neu).toBe(beleg);
  });

  it.skipIf(!existsSync(ALT_REPO))(
    "die Herkunftskopie ist WOERTLICH die Datei aus dem Alt-Repo",
    () => {
      const beleg = readFileSync(HERKUNFT, "utf8");
      const alt = readFileSync(ALT_REPO, "utf8");
      expect(beleg).toBe(alt);
    },
  );
});
