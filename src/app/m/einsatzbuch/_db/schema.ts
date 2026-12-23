/**
 * Datenbank des Moduls einsatzbuch. Stufe 1 trug nur die Audit-Outbox; mit Stufe 2 kamen
 * die Stammdaten (`fahrzeug`, `person`, `stichwort`), `einstellung` und das Schlüsselpaar
 * dazu. Mit Stufe 5 kommen Rechner, Anker, Einmalcodes, Sitzungen und Freigaben dazu (Spec §5.1, §12).
 * Die Einsätze selbst liegen NIE hier, sondern auf dem Einsatzbuch-Rechner.
 */
export { auditOutbox } from "@/core/audit/_db/schema";
import { sql } from "drizzle-orm";
import { check, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const fahrzeug = sqliteTable("fahrzeug", {
  id: text("id").primaryKey(),
  typ: text("typ").notNull(),
  kennung: text("kennung").notNull().unique(),
  ruf: text("ruf").notNull(),
  standort: text("standort").notNull(),
  aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
});
/**
 * `name` folgt der Form „Nachname, Vorname“ (Spec §5.1). `ov` ist seit DRK-488 immer leer: Alle
 * gehören zu Uelzen, der KV unterscheidet keinen Ortsverein mehr. Die Spalte bleibt, weil sie im
 * Draht zur App und im Einsatzformat steht (`_lib/kern/format.ts`, `PersonStand`).
 */
export const person = sqliteTable("person", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  quali: text("quali").notNull(),
  ov: text("ov").notNull().$default(() => ""),
  aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
});
/**
 * Die Qualifikationen des Personals (IDA-282), `rang` 1 = höchste. `person.quali` trägt die
 * Kurzform als Text, nicht die ID: so steht sie im Draht und als Schnappschuss im Einsatz. Ändert
 * sich die Kurzform, zieht die Datenschicht das Personal mit (`qualifikationen.ts`). Kein Trigger
 * `stand_*`: die App bekommt die Liste nicht, nur die Kürzel am Personal.
 */
export const qualifikation = sqliteTable("qualifikation", {
  id: text("id").primaryKey(),
  kurz: text("kurz").notNull().unique(),
  lang: text("lang").notNull(),
  rang: integer("rang").notNull(),
});
export const stichwort = sqliteTable("stichwort", {
  id: text("id").primaryKey(),
  gruppe: text("gruppe").notNull(),
  name: text("name").notNull().unique(),
  reihenfolge: integer("reihenfolge").notNull(),
  aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
});
/** Schlüssel/Wert; `wert` ist JSON (Zahl, Wahrheitswert, Zeichenkette). */
export const einstellung = sqliteTable("einstellung", {
  schluessel: text("schluessel").primaryKey(),
  wert: text("wert").notNull(),
});
/**
 * Verbindung zu einem Umsystem (IDA-359), heute nur `suchlage`: Adresse und Großbild-Token. Das
 * Token geht nur an Suchlage, nie an einen Browser oder Rechner.
 */
export const umsystem = sqliteTable("umsystem", {
  system: text("system").primaryKey(),
  adresse: text("adresse").notNull(),
  token: text("token").notNull(),
  aktualisiertAm: integer("aktualisiert_am", { mode: "timestamp" }).notNull(),
  aktualisiertVon: text("aktualisiert_von").notNull(),
  /** Suchlage hat zuletzt das Sperren abgelehnt (Link ohne „Für die IUK-Suite“); `null` sonst. Nicht auditiert. */
  sperreAbgelehntAm: integer("sperre_abgelehnt_am", { mode: "timestamp" }),
});
/**
 * Einsätze von Umsystemen, die ein versiegelter Block nennt (IDA-359), gemeldet mit dem Anker. Sie
 * fehlen in der Auswahl jedes Rechners, und die Suite reicht sie an das Umsystem weiter, das den
 * Einsatz daraufhin sperrt. `weitergegebenAm` ist gesetzt, sobald das Umsystem geantwortet hat (auch
 * „gibt es nicht“); bis dahin versucht die Suite es bei jeder Anker-Meldung und jeder Abfrage der
 * Liste erneut. Der erste Block, der einen Einsatz nennt, bleibt.
 */
export const umsystemVerknuepfung = sqliteTable("umsystem_verknuepfung", {
  system: text("system").notNull(),
  einsatzId: text("einsatz_id").notNull(),
  rechnerId: text("rechner_id").notNull(),
  block: integer("block").notNull(),
  gemeldetAm: integer("gemeldet_am", { mode: "timestamp" }).notNull(),
  weitergegebenAm: integer("weitergegeben_am", { mode: "timestamp" }),
}, (t) => [primaryKey({ columns: [t.system, t.einsatzId] })]);
/**
 * Straßen und Orte je Postleitzahl (IDA-480), zwischengespeichert aus der OpenPLZ API für die
 * Vorschläge im Formular (`api/adressen`). `inhalt` ist die Antwort an den Rechner als JSON
 * (`adressenAntwort`). Nicht auditiert: kein Eingang der Verwaltung.
 */
export const plzVerzeichnis = sqliteTable("plz_verzeichnis", {
  plz: text("plz").primaryKey(),
  inhalt: text("inhalt").notNull(),
  abgerufenAm: integer("abgerufen_am", { mode: "timestamp" }).notNull(),
});
/**
 * Spec §5.1 + §12: `rechnerId` NULL = das echte Paar (genau eines), sonst ein Test-Paar.
 * Der Fremdschlüssel auf `rechner` ist eine Konsistenzregel per Trigger (Stufe 5, kein FK:
 * Neuaufbau der Tabelle müsste sonst alle Audit-Trigger neu anlegen). `privatVerschluesselt` ist
 * "<iv base64>:<ct base64>", AES-256-GCM mit dem KEK, AAD = `einsatzbuch/v1/privat/<schluesselId>`.
 */
export const schluesselpaar = sqliteTable("schluesselpaar", {
  id: text("id").primaryKey(),
  rechnerId: text("rechner_id"),
  art: text("art", { enum: ["echt", "test"] }).notNull(),
  schluesselId: text("schluessel_id").notNull().unique(),
  oeffentlich: text("oeffentlich").notNull(),
  privatVerschluesselt: text("privat_verschluesselt").notNull(),
  /**
   * Quantensicherer Teil (IDA-481, Umschlag v2): öffentlicher ML-KEM-768-Schlüssel (Base64, 1184
   * Byte) und der Seed, verschlüsselt wie `privatVerschluesselt` (AAD `einsatzbuch/v2/mlkem/<id>`).
   * Beide fehlen bei Paaren von vor IDA-481, bis `einsatzbuch:schluessel quantensicher` sie ergänzt.
   */
  mlkemOeffentlich: text("mlkem_oeffentlich"),
  mlkemVerschluesselt: text("mlkem_verschluesselt"),
  erzeugtAm: integer("erzeugt_am", { mode: "timestamp" }).notNull(),
}, (t) => [
  uniqueIndex("schluesselpaar_echt_einzig").on(t.art).where(sql`art = 'echt'`),
  check("schluesselpaar_art_rechner", sql`(art = 'echt' AND rechner_id IS NULL) OR (art = 'test' AND rechner_id IS NOT NULL)`),
]);
/** Genau eine Zeile (id = 1). Trigger `stand_*` zählen jede Änderung an den vier Stammdatentabellen. */
export const stammdatenstand = sqliteTable("stammdatenstand", {
  id: integer("id").primaryKey(),
  version: integer("version").notNull(),
});
/**
 * Der Einsatzbuch-Rechner der App (Spec §5.1, §12): höchstens ein aktiver echter Rechner
 * (`rechner_echt_aktiv`, Teilindex ohne `widerrufen_am`), daneben beliebig viele Test-Rechner.
 * `letzterKontakt`/`letzteSicherung` sind reine Kontaktzeiten; ein Update, das nur sie ändert,
 * bleibt unauditiert (`AUDIT_TABLES.einsatzbuch.rechner.unauditedColumns`).
 */
export const rechner = sqliteTable("rechner", {
  id: text("id").primaryKey(),
  art: text("art", { enum: ["echt", "test"] }).notNull(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  eingerichtetAm: integer("eingerichtet_am", { mode: "timestamp" }).notNull(),
  eingerichtetVon: text("eingerichtet_von").notNull(),
  eingerichtetVonSub: text("eingerichtet_von_sub").notNull(),
  letzterKontakt: integer("letzter_kontakt", { mode: "timestamp" }),
  letzteSicherung: text("letzte_sicherung"),
  widerrufenAm: integer("widerrufen_am", { mode: "timestamp" }),
}, (t) => [
  uniqueIndex("rechner_echt_aktiv").on(t.art).where(sql`art = 'echt' AND widerrufen_am IS NULL`),
  check("rechner_art", sql`art IN ('echt','test')`),
]);
/** Bestätigte Blockhashes je Rechner (Spec §12); PK (rechnerId, block). Kein Audit: reine Meldungen. */
export const anker = sqliteTable("anker", {
  rechnerId: text("rechner_id").notNull().references(() => rechner.id, { onDelete: "cascade" }),
  block: integer("block").notNull(),
  hash: text("hash").notNull(),
  gemeldetAm: integer("gemeldet_am", { mode: "timestamp" }).notNull(),
}, (t) => [primaryKey({ columns: [t.rechnerId, t.block] })]);
/** Erkannte Anker-Abweichungen je Rechner (Spec §12); auditiert. */
export const ankerAbweichung = sqliteTable("anker_abweichung", {
  id: text("id").primaryKey(),
  rechnerId: text("rechner_id").notNull().references(() => rechner.id, { onDelete: "cascade" }),
  block: integer("block").notNull(),
  erwartet: text("erwartet").notNull(),
  gemeldet: text("gemeldet").notNull(),
  zeitpunkt: integer("zeitpunkt", { mode: "timestamp" }).notNull(),
});
/** Einmalcode der Anmeldung (Spec §5.1); kurzlebig, kein Audit — die Sitzung ist nachvollziehbar. */
export const einmalcode = sqliteTable("einmalcode", {
  codeHash: text("code_hash").primaryKey(),
  challenge: text("challenge").notNull(),
  sub: text("sub").notNull(),
  name: text("name").notNull(),
  ablauf: integer("ablauf", { mode: "timestamp" }).notNull(),
  eingeloestAm: integer("eingeloest_am", { mode: "timestamp" }),
  einrichtungArt: text("einrichtung_art", { enum: ["echt", "test"] }),
  rechnerName: text("rechner_name"),
  ersetzen: integer("ersetzen", { mode: "boolean" }).notNull().default(false),
}, () => [
  check("einmalcode_einrichtung_art", sql`einrichtung_art IS NULL OR einrichtung_art IN ('echt','test')`),
]);
/** Verwaltungssitzung der App (Spec §5.1, §12); technisch (30 min), kein Audit — jede Freigabe steht in `freigabe`. */
export const sitzung = sqliteTable("sitzung", {
  tokenHash: text("token_hash").primaryKey(),
  sub: text("sub").notNull(),
  name: text("name").notNull(),
  ablauf: integer("ablauf", { mode: "timestamp" }).notNull(),
  rechnerId: text("rechner_id").references(() => rechner.id, { onDelete: "cascade" }),
  einrichtungArt: text("einrichtung_art", { enum: ["echt", "test"] }),
  rechnerName: text("rechner_name"),
  ersetzen: integer("ersetzen", { mode: "boolean" }).notNull().default(false),
  eingerichtet: integer("eingerichtet", { mode: "boolean" }).notNull().default(false),
}, () => [
  check("sitzung_einrichtung_art", sql`einrichtung_art IS NULL OR einrichtung_art IN ('echt','test')`),
]);
/** Protokoll jeder Schlüsselfreigabe (Spec §12, Entscheidung 4); auditiert, ohne FK — überlebt das Löschen des Rechners. */
export const freigabe = sqliteTable("freigabe", {
  id: text("id").primaryKey(),
  zeitpunkt: integer("zeitpunkt", { mode: "timestamp" }).notNull(),
  sub: text("sub").notNull(),
  name: text("name").notNull(),
  art: text("art", { enum: ["echt", "test"] }).notNull(),
  rechnerId: text("rechner_id").notNull(),
  rechnerName: text("rechner_name").notNull(),
  bloecke: text("bloecke").notNull(),
  anzahl: integer("anzahl").notNull(),
}, () => [
  check("freigabe_art", sql`art IN ('echt','test')`),
]);
