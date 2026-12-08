/**
 * Die Datenbank des Moduls `abstimmen` (geheime Wahlen und Umfragen).
 *
 * Wahlgeheimnis (Spec „Wahlgeheimnis — technische Deckung"): Urne und Stimmzettel tragen keine Zeit,
 * keinen Code-, Geräte- oder IP-Bezug und sind `WITHOUT ROWID` mit Zufallsschlüssel — die Reihenfolge des
 * Eingangs lässt sich nicht aus der Tabelle lesen. Drizzle kann `WITHOUT ROWID` nicht ausdrücken; die
 * Migration `0001_wahlen.sql` ist dafür von Hand nachgezogen, `geheimnis-schema.test.ts` riegelt ab.
 * Zeiten als Millisekunden seit 1970.
 */
export { auditOutbox } from "@/core/audit/_db/schema";
import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { WAHL_REIHENFOLGE, WAHL_STATUS } from "../_lib/wahl/zustand";

export const wahlen = sqliteTable("wahlen", {
  id: text("id").primaryKey(),
  besitzerSub: text("besitzer_sub").notNull(),
  titel: text("titel").notNull(),
  beschreibung: text("beschreibung").notNull().default(""),
  plaetze: integer("plaetze").notNull(),
  reihenfolge: text("reihenfolge", { enum: WAHL_REIHENFOLGE }).notNull(),
  status: text("status", { enum: WAHL_STATUS }).notNull(),
  frist: integer("frist"),
  /** Öffentlicher Auszählschlüssel (P-256 roh, base64url); gesetzt beim Öffnen. */
  oeffentlicherSchluessel: text("oeffentlicher_schluessel"),
  /** Geheimnis im Beamer-Link: einzige Berechtigung dort (Vorbild `feedback/beamer`). */
  beamerGeheimnis: text("beamer_geheimnis").notNull(),
  ergebnisOeffentlich: integer("ergebnis_oeffentlich", { mode: "boolean" }).notNull().default(false),
  erstellt: integer("erstellt").notNull(),
}, (t) => [
  uniqueIndex("wahlen_beamer_idx").on(t.beamerGeheimnis),
  index("wahlen_besitzer_idx").on(t.besitzerSub),
  check("wahlen_status", sql`status IN ('entwurf','offen','geschlossen','ausgezaehlt')`),
  check("wahlen_reihenfolge", sql`reihenfolge IN ('alphabetisch','eingabe')`),
  check("wahlen_plaetze", sql`plaetze >= 1`),
]);

export const wahlKandidaten = sqliteTable("wahl_kandidaten", {
  id: text("id").primaryKey(),
  wahlId: text("wahl_id").notNull().references(() => wahlen.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  zusatz: text("zusatz"),
  position: integer("position").notNull(),
}, (t) => [index("wahl_kandidaten_wahl_idx").on(t.wahlId, t.position)]);

/**
 * Wahlcodes: nur HMAC-Hash zur Prüfung; `lesbar` (serverseitig verschlüsselt) für Nachdruck, beim
 * Verbrauch oder Ungültigmachen gelöscht. Bewusst ohne Zeitstempel, IP oder Gerät.
 */
export const wahlCodes = sqliteTable("wahl_codes", {
  wahlId: text("wahl_id").notNull().references(() => wahlen.id, { onDelete: "cascade" }),
  nummer: integer("nummer").notNull(),
  hash: text("hash").notNull(),
  lesbar: text("lesbar"),
  verbraucht: integer("verbraucht", { mode: "boolean" }).notNull().default(false),
  ungueltig: integer("ungueltig", { mode: "boolean" }).notNull().default(false),
}, (t) => [
  primaryKey({ columns: [t.wahlId, t.nummer] }),
  uniqueIndex("wahl_codes_hash_idx").on(t.hash),
  check("wahl_codes_lesbar", sql`lesbar IS NULL OR (verbraucht = 0 AND ungueltig = 0)`),
]);

/** Die Urne: verschlüsselte Stimmzettel. `WITHOUT ROWID` (Migration). Nichts sonst — keine Spalte dazu. */
export const wahlUrne = sqliteTable("wahl_urne", {
  id: text("id").primaryKey(),
  wahlId: text("wahl_id").notNull().references(() => wahlen.id, { onDelete: "cascade" }),
  chiffre: text("chiffre").notNull(),
}, (t) => [index("wahl_urne_wahl_idx").on(t.wahlId)]);

/** Gemischte Klartext-Stimmzettel als Nachweis, erst nach der Auszählung. `WITHOUT ROWID` (Migration). */
export const wahlStimmzettel = sqliteTable("wahl_stimmzettel", {
  id: text("id").primaryKey(),
  wahlId: text("wahl_id").notNull().references(() => wahlen.id, { onDelete: "cascade" }),
  inhalt: text("inhalt").notNull(),
}, (t) => [index("wahl_stimmzettel_wahl_idx").on(t.wahlId)]);

export const wahlErgebnis = sqliteTable("wahl_ergebnis", {
  wahlId: text("wahl_id").primaryKey().references(() => wahlen.id, { onDelete: "cascade" }),
  inhalt: text("inhalt").notNull(),
  ausgezaehltAm: integer("ausgezaehlt_am").notNull(),
});
