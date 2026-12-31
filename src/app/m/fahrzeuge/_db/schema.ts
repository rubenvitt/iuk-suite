/**
 * Datenbank des Moduls fahrzeuge (IDA-255): die Fahrzeuge der Bereitschaft als Stammdaten der Suite.
 *
 * DÜNN MIT ABSICHT. Hier steht, WER ein Fahrzeug ist — nicht, was darauf liegt (Lagerbuch), welche
 * Funkgeräte darin stecken (Funkgeräte) oder in welchem Einsatz es fuhr (Einsatzbuch). Jede dieser
 * Apps behält ihre eigene Zeile mit ihren Fachdaten und bekommt nur einen Verweis auf `stammfahrzeug.id`
 * plus einen Abgleich (Plan: Epic IDA-254). Herausgegeben wird nur über `_lib/bereitstellung.ts`.
 *
 * Die Längen folgen dem Einsatzbuch (`einsatzbuch/_lib/stammdaten/schemas.ts`, `fahrzeugEingabe`):
 * was hier gültig ist, muss dort ohne Kürzen ankommen.
 */
export { auditOutbox } from "@/core/audit/_db/schema";
import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";

/**
 * Ein Fahrzeug oder ein Anhänger. Die Tabelle heißt `stammfahrzeug` und nicht `fahrzeug`, weil das
 * Einsatzbuch eine Tabelle `fahrzeug` hat und das Audit-Protokoll Objekttypen nur nach Namen beschriftet
 * (`portal/admin/audit/labels.ts`). `id` ist die eigene, stabile Kennung — Funkkenner und Kennzeichen
 * sind Felder, weil sich beide ändern können (Umstrukturierung, Ummeldung). `null` heißt bei beiden
 * „nicht vergeben“, nie ein Leerstring (`_lib/eingabe.ts` macht aus einem leeren Feld `null`), damit
 * der eindeutige Index zwei Fahrzeuge ohne Kennzeichen zulässt.
 */
export const stammfahrzeug = sqliteTable("stammfahrzeug", {
  id: text("id").primaryKey(),
  art: text("art", { enum: ["fahrzeug", "anhaenger"] }).notNull().default("fahrzeug"),
  /** „RTW“, „KTW-B“, „ELW 1“ — Freitext, wie im Einsatzbuch. */
  typ: text("typ").notNull(),
  /** „Rotkreuz Uelzen 11-83-1“. */
  funkrufname: text("funkrufname").notNull(),
  /** „11-83-1“ — im Einsatzbuch die Spalte `kennung`. */
  funkkenner: text("funkkenner"),
  /** Amtliches Kennzeichen — im Lagerbuch die Spalte `kennung`. */
  kennzeichen: text("kennzeichen"),
  standort: text("standort").notNull(),
  bemerkung: text("bemerkung"),
  aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
  angelegtAm: integer("angelegt_am", { mode: "timestamp" }).notNull(),
  aktualisiertAm: integer("aktualisiert_am", { mode: "timestamp" }).notNull(),
  /**
   * Gelöscht (`loescheFahrzeug`): die Zeile bleibt, damit andere Apps über `_lib/bereitstellung.ts` weiter
   * „außer Dienst“ sehen und Zuordnungen und versiegelte Einsätze ihre Kennung behalten. In der
   * Fahrzeugverwaltung ist sie weg; Funkkenner und Kennzeichen sind wieder frei.
   */
  geloeschtAm: integer("geloescht_am", { mode: "timestamp" }),
  /**
   * Einsatzbereitschaft (IDA-490): ein eigener Status neben `aktiv`. „Außer Dienst“ meldet ab und lässt die
   * anderen Apps die Einheit deaktivieren; eine Sperre wegen eines Bremslichts darf das nicht. Werte in
   * `_lib/technik/typen.ts` (`EINSATZ_STATUS`), geprüft beim Schreiben — keine Tabellenprüfung, weil
   * drizzle-kit dafür die Tabelle neu anlegen müsste.
   */
  einsatzStatus: text("einsatz_status").notNull().default("einsatzbereit"),
  /** Einsatzbereich (eingeschränkt), Begründung (nicht einsatzbereit), offene Frage (ungeklärt); bei einsatzbereit `null`. */
  einsatzText: text("einsatz_text"),
  /** Seit wann der Status gilt; `null`, solange er nie gewechselt hat. */
  einsatzSeit: integer("einsatz_seit", { mode: "timestamp" }),
  /** In der Werkstatt seit (IDA-495); `null` = nicht. Eigene Markierung: `einsatz_status` bleibt darunter stehen. */
  werkstattSeit: integer("werkstatt_seit", { mode: "timestamp" }),
}, (t) => [
  uniqueIndex("stammfahrzeug_funkkenner_idx").on(t.funkkenner).where(sql`geloescht_am IS NULL`),
  uniqueIndex("stammfahrzeug_kennzeichen_idx").on(t.kennzeichen).where(sql`geloescht_am IS NULL`),
  check("stammfahrzeug_art", sql`art IN ('fahrzeug','anhaenger')`),
]);

/**
 * Welche Zeile einer anderen App welches Stammfahrzeug ist (IDA-256). Geschrieben vom Erstimport, gelesen
 * von den Kopplungen der Apps (IDA-257 bis IDA-259) über `_lib/bereitstellung.ts`.
 *
 * `quellId` ist die Kennung in der Quelle: im Einsatzbuch `fahrzeug.id`, im Lagerbuch `lagerorte.id`, bei
 * den Funkgeräten der getrimmte Ort (sie kennen keine Fahrzeugzeile). `stammId = null` heißt „entschieden:
 * kein Fahrzeug“ („Fahrzeughalle“) — so fragt die Vorschau nicht bei jedem Lauf wieder.
 */
export const quellzuordnung = sqliteTable("quellzuordnung", {
  quelle: text("quelle", { enum: ["einsatzbuch", "lagerbuch", "funkgeraete"] }).notNull(),
  quellId: text("quell_id").notNull(),
  stammId: text("stamm_id").references(() => stammfahrzeug.id),
  entschiedenAm: integer("entschieden_am", { mode: "timestamp" }).notNull(),
  entschiedenVon: text("entschieden_von").notNull(),
}, (t) => [
  primaryKey({ columns: [t.quelle, t.quellId] }),
  index("quellzuordnung_stamm_idx").on(t.stammId),
  check("quellzuordnung_quelle", sql`quelle IN ('einsatzbuch','lagerbuch','funkgeraete')`),
]);

/**
 * Die Fahrzeugakte (IDA-299): Technik, Kilometerstand und der aufgezogene Reifensatz, 1:1 zum
 * Stammfahrzeug. Eine fehlende Zeile heißt „leere Akte“ (alles nicht erfasst) — deshalb gab es beim
 * Einführen keinen Backfill, und `_lib/akte/daten.ts` (`ladeAkten`) liest mit LEFT JOIN. `null` heißt
 * überall „nicht erfasst“. Längen in Zentimetern, Gewichte in Kilogramm, Tage als `JJJJ-MM-TT` in der
 * Suite-Zone (`_lib/akte/typen.ts`).
 */
export const fahrzeugakte = sqliteTable("fahrzeugakte", {
  stammId: text("stamm_id").primaryKey().references(() => stammfahrzeug.id),
  modell: text("modell"),
  baujahr: integer("baujahr"),
  laengeCm: integer("laenge_cm"),
  breiteCm: integer("breite_cm"),
  hoeheCm: integer("hoehe_cm"),
  zggKg: integer("zgg_kg"),
  leerKg: integer("leer_kg"),
  /** Führer / Unterführer / Mannschaft — alle drei gesetzt oder alle drei `null`. */
  staerkeF: integer("staerke_f"),
  staerkeU: integer("staerke_u"),
  staerkeM: integer("staerke_m"),
  sitze: integer("sitze"),
  tragen: integer("tragen"),
  /** Antriebsart (`MOTORARTEN` in `_lib/akte/typen.ts`, geprüft in `eingabe.ts`); `null` = nicht erfasst. */
  motorArt: text("motor_art"),
  tueren: integer("tueren"),
  /** Motorleistung in Kilowatt. */
  leistungKw: integer("leistung_kw"),
  /** JSON-Array: je Achse von vorn die Zahl der Reifen (2 einfach, 4 Zwillingsbereifung); die Länge ist die Zahl der Achsen. */
  reifenJeAchse: text("reifen_je_achse", { mode: "json" }).$type<number[]>(),
  fuehrerschein: text("fuehrerschein"),
  /** JSON-Array aus Zeichenketten; „Tempo 100“ ändert die Reifenregel (`_lib/akte/typen.ts`, `TEMPO_100`). */
  besonderheiten: text("besonderheiten", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  km: integer("km"),
  kmAm: text("km_am"),
  /** Art des Satzes, der drauf ist; `null`, solange kein Satz erfasst ist. */
  reifenAufgezogen: text("reifen_aufgezogen", { enum: ["Winter", "Sommer", "Ganzjahres"] }),
}, () => [
  check("fahrzeugakte_reifen_aufgezogen", sql`reifen_aufgezogen IS NULL OR reifen_aufgezogen IN ('Winter','Sommer','Ganzjahres')`),
]);

/** Eine wiederkehrende Prüfung eines Fahrzeugs: HU, UVV, Service oder etwas Eigenes („Feuerlöscher“). */
export const pruefung = sqliteTable("pruefung", {
  id: text("id").primaryKey(),
  stammId: text("stamm_id").notNull().references(() => stammfahrzeug.id),
  art: text("art", { enum: ["HU", "UVV", "Service", "Weitere"] }).notNull(),
  name: text("name").notNull(),
  /** Abstand in Monaten. */
  monate: integer("monate").notNull(),
  /** Zusätzlich nach Kilometern: fällig, was zuerst erreicht ist. */
  kmAbstand: integer("km_abstand"),
  zuletzt: text("zuletzt"),
  /** Kilometerstand bei der letzten Erledigung; nur mit `kmAbstand` gesetzt. */
  zuletztKm: integer("zuletzt_km"),
  /** Von Hand gesetzter nächster Termin; schlägt „zuletzt + Abstand“. */
  vonHand: text("von_hand"),
  bemerkung: text("bemerkung").notNull().default(""),
  angelegtAm: integer("angelegt_am", { mode: "timestamp" }).notNull(),
}, (t) => [
  index("pruefung_stamm_idx").on(t.stammId),
  check("pruefung_art", sql`art IN ('HU','UVV','Service','Weitere')`),
]);

/** Ein Reifensatz eines Fahrzeugs — je Art höchstens einer. `dot` ist `WWJJ` (Herstellwoche und -jahr). */
export const reifensatz = sqliteTable("reifensatz", {
  id: text("id").primaryKey(),
  stammId: text("stamm_id").notNull().references(() => stammfahrzeug.id),
  art: text("art", { enum: ["Winter", "Sommer", "Ganzjahres"] }).notNull(),
  dot: text("dot").notNull(),
  /** Wo der Satz liegt, solange er nicht aufgezogen ist. Leer = nicht erfasst. */
  lager: text("lager").notNull().default(""),
  /** Reifengröße wie auf der Flanke, zum Beispiel „235/65 R17“. Leer = nicht erfasst. */
  groesse: text("groesse").notNull().default(""),
}, (t) => [
  uniqueIndex("reifensatz_stamm_art_idx").on(t.stammId, t.art),
  check("reifensatz_art", sql`art IN ('Winter','Sommer','Ganzjahres')`),
  check("reifensatz_dot", sql`dot GLOB '[0-9][0-9][0-9][0-9]'`),
]);

/**
 * Ein Link für einen Bildschirm in der Fahrzeughalle (IDA-409): wer ihn öffnet, sieht die Hallentafel ohne
 * Anmeldung, bis der Link widerrufen ist (Vorbild `lagemonitor_link`). Gespeichert wird nur der SHA-256 des
 * Schlüssels. `zuletztGesehenAm` setzt jeder Abruf der Tafel, etwa minütlich — deshalb ohne Audit.
 * `anzeige` ist, was der Bildschirm zeigt (IDA-502): „termine“ und Kennungen aus `hallenplan`, mehrere im Wechsel;
 * `null` an Links von vorher, dort entscheidet weiter die Adresse.
 */
export const hallenlink = sqliteTable("hallenlink", {
  id: text("id").primaryKey(),
  bezeichnung: text("bezeichnung").notNull(),
  schluesselHash: text("schluessel_hash").notNull(),
  angelegtAm: integer("angelegt_am", { mode: "timestamp" }).notNull(),
  angelegtVon: text("angelegt_von").notNull(),
  zuletztGesehenAm: integer("zuletzt_gesehen_am", { mode: "timestamp" }),
  anzeige: text("anzeige", { mode: "json" }),
}, (t) => [uniqueIndex("hallenlink_schluessel_idx").on(t.schluesselHash)]);

/**
 * Meldelinks (IDA-490, Etappe 3): `/melden?k=<schluessel>` meldet Mängel an jedem Fahrzeug im Dienst ohne
 * Anmeldung, bis der Link widerrufen ist. Gebaut wie `hallenlink`, gespeichert ist nur der SHA-256.
 */
export const meldelink = sqliteTable("meldelink", {
  id: text("id").primaryKey(),
  bezeichnung: text("bezeichnung").notNull(),
  schluesselHash: text("schluessel_hash").notNull(),
  angelegtAm: integer("angelegt_am", { mode: "timestamp" }).notNull(),
  angelegtVon: text("angelegt_von").notNull(),
  zuletztGesehenAm: integer("zuletzt_gesehen_am", { mode: "timestamp" }),
}, (t) => [uniqueIndex("meldelink_schluessel_idx").on(t.schluesselHash)]);

/**
 * Der Grundriss der Fahrzeughalle eines Standorts (IDA-492), gespeichert als Ganzes. `standort` ist der Freitext aus
 * `stammfahrzeug.standort`. Maße in Zentimetern; `teile` sind Hallenteile, Räume, Tore und Stellplätze samt Fahrzeug
 * (`_lib/halle/regeln.ts`, `PlanTeil`). `stand` zählt mit jedem Speichern hoch und verhindert stilles Überschreiben.
 */
export const hallenplan = sqliteTable("hallenplan", {
  id: text("id").primaryKey(),
  standort: text("standort").notNull(),
  /** Name der Halle, je Standort einmal. */
  name: text("name").notNull(),
  breite: integer("breite").notNull(),
  laenge: integer("laenge").notNull(),
  teile: text("teile", { mode: "json" }).notNull(),
  stand: integer("stand").notNull(),
  geaendertAm: integer("geaendert_am", { mode: "timestamp" }).notNull(),
}, (t) => [uniqueIndex("hallenplan_name_idx").on(t.standort, t.name)]);

/* ---------- Technische Fahrzeugchecks, Fahrzeugmeldungen, Einsatzbereitschaft (IDA-490) ---------- */

/**
 * Ein abgeschlossener Check (technischer Check oder Fuhrparkcheck). `vorlage` hält die Fassung der
 * Prüfpunkte, mit der geprüft wurde (Titel und Reihenfolge), damit ein späterer Katalog alte Checks nicht
 * umschreibt; `ergebnisse` je Punkt das Ergebnis (`_lib/technik/typen.ts`). `vorgangId` macht das
 * Speichern idempotent: dieselbe Sendung zweimal schreibt nichts Neues.
 */
export const technikcheck = sqliteTable("technikcheck", {
  id: text("id").primaryKey(),
  stammId: text("stamm_id").notNull().references(() => stammfahrzeug.id),
  art: text("art", { enum: ["technisch", "fuhrpark"] }).notNull(),
  /** Vor- und Nachname; leer = ohne Namen abgeschlossen. */
  name: text("name").notNull(),
  /** `null` beim Anhänger. */
  km: integer("km"),
  /** Stand der Akte beim Abschluss. */
  kmVorher: integer("km_vorher"),
  kmHinweis: text("km_hinweis", { enum: ["uebernommen", "gleich", "niedriger", "anhaenger"] }),
  vorlage: text("vorlage", { mode: "json" }).notNull(),
  ergebnisse: text("ergebnisse", { mode: "json" }).notNull(),
  bemerkung: text("bemerkung"),
  abgeschlossenAm: integer("abgeschlossen_am", { mode: "timestamp" }).notNull(),
  vorgangId: text("vorgang_id").notNull(),
  quelleTyp: text("quelle_typ", { enum: ["oidc", "uebergang", "meldelink"] }).notNull(),
  quelleId: text("quelle_id"),
}, (t) => [
  uniqueIndex("technikcheck_vorgang_idx").on(t.vorgangId),
  index("technikcheck_stamm_idx").on(t.stammId, t.abgeschlossenAm),
  check("technikcheck_art", sql`art IN ('technisch','fuhrpark')`),
  check("technikcheck_km_hinweis", sql`km_hinweis IS NULL OR km_hinweis IN ('uebernommen','gleich','niedriger','anhaenger')`),
  check("technikcheck_quelle_typ", sql`quelle_typ IN ('oidc','uebergang','meldelink')`),
]);

/**
 * Der Fuhrparkcheck eines Fahrzeugs (Etappe 4), 1:1 zum Stammfahrzeug; eine fehlende Zeile heißt „kein Termin, keine
 * eigenen Punkte“. `termin` ist der erste Termin von Hand (`JJJJ-MM-TT`) und zählt nur bis zum ersten Abschluss.
 * `zusatz` sind die eigenen Kategorien und Punkte in ihrer Reihenfolge (`_lib/technik/fuhrparkRegeln.ts`).
 */
export const fuhrparkplan = sqliteTable("fuhrparkplan", {
  stammId: text("stamm_id").primaryKey().references(() => stammfahrzeug.id),
  termin: text("termin"),
  zusatz: text("zusatz", { mode: "json" }).notNull().default(sql`'[]'`),
});

/**
 * Ein Mangel am Fahrzeug, ein Vorgang. `vorgangId` + `position` sind zusammen eindeutig (Idempotenz einer
 * Sendung mit mehreren Mängeln). `kategorie`/`punkt` sind Schlüssel aus `_lib/technik/katalog.ts`, `null`
 * = freier Eintrag; `punktTitel` hält den Titel zum Zeitpunkt der Meldung. `erledigtAm` ist ein
 * Kalendertag `JJJJ-MM-TT`. `sofortVermerktAm` setzt der Sofort-Push — deshalb ohne Audit.
 */
export const fahrzeugmeldung = sqliteTable("fahrzeugmeldung", {
  id: text("id").primaryKey(),
  stammId: text("stamm_id").notNull().references(() => stammfahrzeug.id),
  vorgangId: text("vorgang_id").notNull(),
  position: integer("position").notNull(),
  herkunft: text("herkunft", { enum: ["technikcheck", "fuhrparkcheck", "direkt"] }).notNull(),
  kategorie: text("kategorie"),
  punkt: text("punkt"),
  punktTitel: text("punkt_titel"),
  beschreibung: text("beschreibung").notNull(),
  schadensstelle: text("schadensstelle"),
  einschaetzung: text("einschaetzung", { enum: ["einsatzbereit", "unklar", "nicht_einsatzbereit"] }).notNull(),
  status: text("status", { enum: ["offen", "in_bearbeitung", "erledigt"] }).notNull().default("offen"),
  zustaendig: text("zustaendig"),
  notizen: text("notizen"),
  massnahme: text("massnahme"),
  erledigtAm: text("erledigt_am"),
  /** Wer gemeldet hat; leer = aus einem Check ohne Namen. */
  name: text("name").notNull(),
  gemeldetAm: integer("gemeldet_am", { mode: "timestamp" }).notNull(),
  /** Anzahl der Fotos unter `meldungen/<id>-<n>.jpg`. */
  fotos: integer("fotos").notNull().default(0),
  sofortVermerktAm: integer("sofort_vermerkt_am", { mode: "timestamp" }),
}, (t) => [
  uniqueIndex("fahrzeugmeldung_vorgang_idx").on(t.vorgangId, t.position),
  index("fahrzeugmeldung_stamm_idx").on(t.stammId, t.status),
  check("fahrzeugmeldung_herkunft", sql`herkunft IN ('technikcheck','fuhrparkcheck','direkt')`),
  check("fahrzeugmeldung_einschaetzung", sql`einschaetzung IN ('einsatzbereit','unklar','nicht_einsatzbereit')`),
  check("fahrzeugmeldung_status", sql`status IN ('offen','in_bearbeitung','erledigt')`),
]);

/**
 * Jeder Wechsel der Einsatzbereitschaft. `meldungId` ist gesetzt, wenn eine Meldung ihn ausgelöst hat;
 * `bestaetigt` hält die ausdrückliche Bestätigung einer Freigabe aus `nicht_einsatzbereit` fest.
 */
export const einsatzwechsel = sqliteTable("einsatzwechsel", {
  id: text("id").primaryKey(),
  stammId: text("stamm_id").notNull().references(() => stammfahrzeug.id),
  von: text("von").notNull(),
  nach: text("nach").notNull(),
  text: text("text"),
  /** Wer gewechselt hat. */
  name: text("name").notNull(),
  am: integer("am", { mode: "timestamp" }).notNull(),
  meldungId: text("meldung_id").references((): AnySQLiteColumn => fahrzeugmeldung.id),
  bestaetigt: integer("bestaetigt", { mode: "boolean" }).notNull().default(false),
}, (t) => [index("einsatzwechsel_stamm_idx").on(t.stammId, t.am)]);

/**
 * Eine Ergänzung zu einer bestehenden Meldung (Etappe 3; im Check „Bereits gemeldet“). `checkId` ist
 * gesetzt, wenn sie aus einem Check kommt. `vorgangId` + `meldungId` zusammen eindeutig (Idempotenz).
 */
export const meldungsergaenzung = sqliteTable("meldungsergaenzung", {
  id: text("id").primaryKey(),
  meldungId: text("meldung_id").notNull().references(() => fahrzeugmeldung.id),
  name: text("name").notNull(),
  am: integer("am", { mode: "timestamp" }).notNull(),
  beobachtung: text("beobachtung").notNull(),
  fotos: integer("fotos").notNull().default(0),
  checkId: text("check_id").references(() => technikcheck.id),
  vorgangId: text("vorgang_id").notNull(),
}, (t) => [
  uniqueIndex("meldungsergaenzung_vorgang_idx").on(t.vorgangId, t.meldungId),
  index("meldungsergaenzung_meldung_idx").on(t.meldungId),
]);

/** Meldung ↔ Check: `neu` (im Check gemeldet) oder `erneut` (im Check als bereits gemeldet bestätigt). */
export const meldungsverknuepfung = sqliteTable("meldungsverknuepfung", {
  meldungId: text("meldung_id").notNull().references(() => fahrzeugmeldung.id),
  checkId: text("check_id").notNull().references(() => technikcheck.id),
  art: text("art", { enum: ["neu", "erneut"] }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.meldungId, t.checkId] }),
  index("meldungsverknuepfung_check_idx").on(t.checkId),
  check("meldungsverknuepfung_art", sql`art IN ('neu','erneut')`),
]);

/** Was sich an einer Meldung geändert hat, als Satz („Status: In Bearbeitung“), mit Name und Zeit. */
export const meldungsverlauf = sqliteTable("meldungsverlauf", {
  id: text("id").primaryKey(),
  meldungId: text("meldung_id").notNull().references(() => fahrzeugmeldung.id),
  am: integer("am", { mode: "timestamp" }).notNull(),
  name: text("name").notNull(),
  was: text("was").notNull(),
}, (t) => [index("meldungsverlauf_meldung_idx").on(t.meldungId, t.am)]);
