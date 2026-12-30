/**
 * Die Datenbank des Moduls `wiki` (WIKI-5, Vorgabe `wiki-poc/SPEC.md`): Bereiche mit Seitenbaum, Fassungen,
 * Dateien an Seiten, Freigabelinks je Bereich und API-Schlüssel. Zeiten als Millisekunden seit 1970
 * (`integer`), wie im Modul `schichtplan`.
 *
 * Neben den Tabellen hier legt die erste Migration von Hand die Volltextsuche an: die virtuelle FTS5-Tabelle
 * `seiten_suche` und drei Trigger an `seiten`, die sie nachführen (nur Seiten außerhalb des Papierkorbs).
 * Drizzle kennt virtuelle Tabellen nicht; gelesen wird sie in `_lib/suche.ts` mit rohem SQL.
 *
 * Gruppen (WIKI-3): Pocket ID kennt nur `wiki-nutzer` und `wiki-admin` (Modulzugang). Wer welchen Bereich lesen
 * und schreiben darf, regeln die eigenen Gruppen des Wikis (`gruppen`, `gruppen_mitglieder`), die Modul-Admins in
 * der Verwaltung pflegen; `bereiche.lesen`/`schreiben` nennen deren Kennungen (Vorbild `wartung`, IDA-337).
 *
 * Personenbezug: `geaendert_von_*`, `von_*`, `angelegt_von_*`, Mitglieder und `personen` zeigt nur die App. Was an API und MCP geht,
 * läuft durch die Abbilder in `_lib/dto.ts`, die diese Felder weglassen.
 */
export { auditOutbox } from "@/core/audit/_db/schema";
import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const bereiche = sqliteTable("bereiche", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  /** Frühere Slugs (JSON-Liste): die alten Adressen leiten auf die neue um und bleiben für andere Bereiche gesperrt.
   *  Ohne CHECK: der baute die Tabelle neu, und ihr `DROP` löschte per Kaskade alle Seiten. */
  alteSlugs: text("alte_slugs", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  sortierung: integer("sortierung").notNull().default(0),
  /** Alle mit Modulzugang dürfen lesen. Neu = nein: ein Bereich beginnt bei den Admins, Gruppen kommen dazu. */
  lesenAlle: integer("lesen_alle", { mode: "boolean" }).notNull().default(false),
  /** Wiki-Gruppen (`gruppen.id`), die lesen dürfen (JSON-Liste). Leer = keine weitere Gruppe. */
  lesen: text("lesen", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  /** Wiki-Gruppen (`gruppen.id`), die schreiben dürfen (JSON-Liste). Leer = nur Modul-Admins. */
  schreiben: text("schreiben", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  freigabeAn: integer("freigabe_an", { mode: "boolean" }).notNull().default(false),
  /** Der Freigabelink im Klartext — die Verwaltung zeigt ihn wieder an. Gesucht wird über `freigabe_hash`. */
  freigabeToken: text("freigabe_token"),
  /** SHA-256 (hex) des Tokens; der eindeutige Index ist der einzige Weg vom Link zum Bereich. */
  freigabeHash: text("freigabe_hash"),
  /** Gewählte Gültigkeit in Tagen (30, 90) oder `null` = unbegrenzt. */
  freigabeGueltigTage: integer("freigabe_gueltig_tage"),
  freigabeAblaufAm: integer("freigabe_ablauf_am"),
  angelegtAm: integer("angelegt_am").notNull(),
  geaendertAm: integer("geaendert_am").notNull(),
}, (t) => [
  uniqueIndex("bereiche_slug_idx").on(t.slug),
  uniqueIndex("bereiche_freigabe_hash_idx").on(t.freigabeHash),
  check("bereiche_lesen_json", sql`json_valid(lesen)`),
  check("bereiche_schreiben_json", sql`json_valid(schreiben)`),
]);

export const seiten = sqliteTable("seiten", {
  id: text("id").primaryKey(),
  bereichId: text("bereich_id").notNull().references(() => bereiche.id, { onDelete: "cascade" }),
  /** Elternseite im selben Bereich; `null` = oberste Ebene. Ohne Fremdschlüssel: verschieben prüft `_lib/seiten.ts`. */
  elternId: text("eltern_id"),
  titel: text("titel").notNull(),
  /** Eindeutig je Bereich, beim Anlegen aus dem Titel; bleibt beim Umbenennen stehen (Links bleiben gültig). */
  slug: text("slug").notNull(),
  inhalt: text("inhalt").notNull().default(""),
  sortierung: integer("sortierung").notNull().default(0),
  /** Steigt mit jeder gespeicherten Fassung; Ändern verlangt die zuletzt gelesene (Konflikt sonst). */
  revision: integer("revision").notNull().default(1),
  angelegtAm: integer("angelegt_am").notNull(),
  geaendertAm: integer("geaendert_am").notNull(),
  geaendertVonSub: text("geaendert_von_sub"),
  geaendertVonName: text("geaendert_von_name"),
  /** Papierkorb: gesetzt = gelöscht. Alle Seiten eines Löschvorgangs tragen denselben Wert. */
  geloeschtAm: integer("geloescht_am"),
}, (t) => [
  uniqueIndex("seiten_bereich_slug_idx").on(t.bereichId, t.slug),
  index("seiten_baum_idx").on(t.bereichId, t.elternId, t.sortierung),
]);

export const revisionen = sqliteTable("revisionen", {
  id: text("id").primaryKey(),
  seiteId: text("seite_id").notNull().references(() => seiten.id, { onDelete: "cascade" }),
  /** Gleich `seiten.revision` der Fassung, die sie festhält. */
  nr: integer("nr").notNull(),
  titel: text("titel").notNull(),
  inhalt: text("inhalt").notNull(),
  notiz: text("notiz").notNull().default(""),
  am: integer("am").notNull(),
  vonSub: text("von_sub"),
  vonName: text("von_name"),
}, (t) => [uniqueIndex("revisionen_seite_nr_idx").on(t.seiteId, t.nr)]);

export const dateien = sqliteTable("seiten_dateien", {
  /** UUID; zugleich der Dateiname der Ablage (`_lib/dateien.ts`). */
  id: text("id").primaryKey(),
  seiteId: text("seite_id").notNull().references(() => seiten.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  art: text("art", { enum: ["bild", "anhang"] }).notNull(),
  groesse: integer("groesse").notNull(),
  angelegtAm: integer("angelegt_am").notNull(),
  angelegtVonSub: text("angelegt_von_sub"),
  angelegtVonName: text("angelegt_von_name"),
}, (t) => [index("seiten_dateien_seite_idx").on(t.seiteId)]);

/** Aufrufe über den Freigabelink je Tag (Suite-Zone) — ohne IP, ohne Personenbezug. */
export const freigabeAufrufe = sqliteTable("freigabe_aufrufe", {
  bereichId: text("bereich_id").notNull().references(() => bereiche.id, { onDelete: "cascade" }),
  /** `JJJJ-MM-TT` in der Suite-Zone. */
  tag: text("tag").notNull(),
  anzahl: integer("anzahl").notNull().default(0),
  zuletztAm: integer("zuletzt_am").notNull(),
}, (t) => [primaryKey({ columns: [t.bereichId, t.tag] })]);

export const apiSchluessel = sqliteTable("api_schluessel", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** SHA-256 (hex) des ganzen Schlüssels (`wk_…`). Der Klartext existiert nur beim Anlegen. */
  hash: text("hash").notNull(),
  /** Die ersten Zeichen (`wk_` plus vier), damit die Verwaltung Schlüssel unterscheiden kann. */
  anfang: text("anfang").notNull(),
  recht: text("recht", { enum: ["lesen", "schreiben"] }).notNull(),
  /** Bereiche, auf die der Schlüssel wirkt (JSON-Liste von Kennungen, mindestens einer). */
  bereichIds: text("bereich_ids", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  angelegtAm: integer("angelegt_am").notNull(),
  zuletztAm: integer("zuletzt_am"),
  widerrufenAm: integer("widerrufen_am"),
}, (t) => [
  uniqueIndex("api_schluessel_hash_idx").on(t.hash),
  check("api_schluessel_bereich_ids_json", sql`json_valid(bereich_ids)`),
]);

/** Eine Gruppe des Wikis (WIKI-3). Nur Modul-Admins legen sie an; Bereiche nennen sie in `lesen`/`schreiben`. */
export const gruppen = sqliteTable("gruppen", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  sortierung: integer("sortierung").notNull().default(0),
  angelegtAm: integer("angelegt_am").notNull(),
  geaendertAm: integer("geaendert_am").notNull(),
}, (t) => [uniqueIndex("gruppen_name_idx").on(t.name)]);

/**
 * Wer zu einer Gruppe gehört. `nutzer` ist der OIDC-`sub` und entscheidet; `name` ist der Anzeigename beim
 * Zuordnen und steht nur in der Verwaltung.
 */
export const gruppenMitglieder = sqliteTable("gruppen_mitglieder", {
  gruppeId: text("gruppe_id").notNull().references(() => gruppen.id, { onDelete: "cascade" }),
  nutzer: text("nutzer").notNull(),
  name: text("name").notNull(),
  angelegtAm: integer("angelegt_am").notNull(),
}, (t) => [
  primaryKey({ columns: [t.gruppeId, t.nutzer] }),
  index("gruppen_mitglieder_nutzer_idx").on(t.nutzer),
]);

/**
 * BEKANNTE PERSONEN (Vorbild `wartung`, `person`): wer das Wiki geöffnet hat, mit Anzeigenamen. Quelle der
 * Personensuche neben dem Verzeichnis. Ein Namens-Cache, keine Rechte.
 */
export const personen = sqliteTable("personen", {
  nutzer: text("nutzer").primaryKey(),
  name: text("name").notNull(),
});
