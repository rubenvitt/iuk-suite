export { auditOutbox } from "@/core/audit/_db/schema";
import { sql } from "drizzle-orm";
import {
  sqliteTable, text, integer, index, primaryKey, uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import { nanoid } from "nanoid";

/**
 * Das Zielschema von `lagerbuch` — 16 Tabellen, 1:1 aus
 * `lagerbuch/src/db/schema.ts` @ ca04eb1, mit vier benannten Abweichungen
 * (S1–S4, §4.1).
 *
 * KEIN "use client", KEIN Icon-Import (Fallen 6 und 7).
 *
 * ZEIT IST UNIX-SEKUNDEN: jede Zeitspalte traegt `{ mode: "timestamp" }`, NIEMALS
 * `timestamp_ms`. m/qr/_db/schema.ts:19-20 macht es anders, und ein Copy-Paste von
 * dort ist der wahrscheinlichste Weg in den Faktor-1000-Fehler. Er waere
 * PARITAETSGRUEN — beide Arme des Paritaetschecks fuehren dieselbe Umrechnung —,
 * waehrend das ganze Journal um Jahrtausende umdatiert ist (1:1-Pflicht 7).
 * `_db/migrations.test.ts` prueft deshalb den ROHEN Spaltenwert auf zehn Stellen.
 *
 * KEINE ID WIRD BEIM IMPORT NEU VERGEBEN, fuer keine der 16 Tabellen:
 * `artikel.id` steckt als QR auf gedruckten Regaletiketten und existiert dort
 * ausschliesslich als Pixelmuster (das Etikett traegt keinen abtippbaren
 * Identifikator), `soll_positionen.id` steht in historischen checks.ergebnis-JSONs,
 * `tokens.id` im jose-Cookie jeder laufenden Helfer-Sitzung, und `buchungen.id` ist
 * der Tiebreaker jeder deterministischen Sortierung.
 */

/** nanoid() mit den Vorgabewerten: 21 Zeichen, 64er-Alphabet inkl. `-` und `_`,
 *  case-sensitiv. 1:1 aus `lagerbuch/src/db/schema.ts:4`. Es gibt bewusst KEINEN
 *  Validator der Form /^[a-z0-9]+$/ — er gaebe fuer rund jeden 32. Zeichenplatz ein
 *  stilles 404. Der Kollisionsschutz ist der Primaerschluessel selbst. */
export const newId = () => nanoid();

export const lagerorte = sqliteTable(
  "lagerorte",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    typ: text("typ", { enum: ["lager", "fahrzeug"] }).notNull(),
    kennung: text("kennung"),
    aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
    // Optionale Vorlage, an der ein Fahrzeug haengt. null = individuell gepackt.
    // DER FREMDSCHLUESSEL ZEIGT „RUECKWAERTS" — lagerorte ist die aeltere und
    // zentralere Tabelle. Kein Fehler, aber er bestimmt die Einfuegereihenfolge des
    // Imports (§4.14): fahrzeug_templates VOR lagerorte.
    templateId: text("template_id").references(() => fahrzeugTemplates.id),
    /**
     * DRK-297 — der Elternort. `null` heisst „eigenstaendig": der Handlager und
     * jedes Fahrzeug. Gesetzt heisst „Schrank innerhalb dieses Orts".
     *
     * ⚠️ DIE RUECKGABEANNOTATION `: AnySQLiteColumn` IST PFLICHT, nicht Zierde:
     * ohne sie laeuft TypeScript bei der Selbstreferenz in eine zirkulaere
     * Inferenz und bricht mit „implicitly has type 'any'" ab.
     *
     * ⚠️ EIN IMPORT MUSS ELTERN VOR KINDERN SCHREIBEN. `lagerorte` trug bisher
     * nur den Rueckwaerts-FK auf `fahrzeug_templates`; jetzt auch einen auf sich
     * selbst.
     */
    parentId: text("parent_id").references((): AnySQLiteColumn => lagerorte.id),
    /** Freitext am ORT, nicht an Charge oder Artikel („Zugang ueber LvD — anrufen").
     *  `null` heisst „kein Hinweis" — nie ein Leerstring. */
    zugangshinweis: text("zugangshinweis"),
    /**
     * Reihenfolge innerhalb des Elternorts. SIE IST FACHLICH, NICHT KOSMETISCH:
     * bei gleichem Verfall entscheidet sie, welchen Ort eine Entnahme zuerst
     * anfasst (`_lib/domain/fefo.ts`, vierter Sortierrang). Der GF-Schrank steht
     * hinten, damit niemand ohne Not anrufen muss.
     */
    sortierung: integer("sortierung").notNull().default(0),
    /**
     * DRK-309 — IST DIESE EINHEIT EIN FAHRZEUG ODER EINE TASCHE?
     *
     * `typ` beantwortet das NICHT und soll es auch nicht: `typ` trennt den
     * Bestandsort (`lager`) vom beweglichen Bestandstraeger (`fahrzeug`), und
     * an dieser Trennung haengt jeder Schreibpfad des Moduls. Eine Tasche ist
     * fachlich dasselbe wie ein Fahrzeug — sie faehrt mit, sie hat ein Soll,
     * sie wird gecheckt —, nur eben keins. Deshalb eine ZWEITE Spalte neben
     * `typ`, nicht ein dritter Wert IN `typ`: ein `typ = "tasche"` haette jede
     * der 21 Stellen, die heute `typ === "fahrzeug"` fragen, still auf „nein"
     * gestellt, und das Ergebnis waere eine Tasche gewesen, die man anlegen,
     * aber nicht bestuecken, nicht checken und nicht bebuchen kann.
     *
     * ⚠️ `null` HEISST „NOCH NICHT ZUGEORDNET", NICHT „KEINS VON BEIDEN".
     * Migration 0010 macht KEINEN Backfill — niemand ausser der Betreiberin
     * weiss, welche der bestehenden Zeilen in Wahrheit eine Tasche ist, und
     * ein geratener Wert waere nicht als Rateergebnis erkennbar. Der
     * Zwischenstand ist damit ausdruecklich erlaubt und wird in der Liste als
     * „nicht zugeordnet" gezeigt. NEUE Einheiten tragen die Angabe IMMER:
     * `createFahrzeug` verlangt sie (`_actions/fahrzeuge.ts`), und das ist die
     * einzige Stelle, an der das Modul eine anlegt.
     *
     * ⚠️ SIE GILT NUR FUER `typ = "fahrzeug"`. Ein Lagerort und ein Schrank
     * tragen dauerhaft `null`, und dort heisst es weder „Tasche" noch „offen"
     * — es heisst „die Frage stellt sich nicht". Jeder Lesepfad, der die Art
     * anzeigt, filtert vorher auf `typ`; wer das vergisst, zeigt dem
     * Handlager einen Chip „nicht zugeordnet".
     */
    einheitenart: text("einheitenart", { enum: ["fahrzeug", "tasche"] }),
    /**
     * IDA-258 — das Stammfahrzeug der Fahrzeugverwaltung (Modul fahrzeuge), aus dem Name und
     * Kennzeichen dieser Einheit kommen. Nur bei `einheitenart = "fahrzeug"`; Taschen bleiben lokal.
     * Kein Fremdschlüssel: die Stammdaten leben in einer anderen Datenbank, gesetzt wird der Wert
     * allein durch den Abgleich (`_lib/stammAbgleich.ts`) und das Anlegen aus dem Stamm.
     */
    stammId: text("stamm_id"),
    /**
     * IDA-441 — der Fachplan dieser Einheit: welche Fächer sie hat und wo sie liegen (Seite,
     * Reihenfolge). `null` heißt „keiner zugewiesen“; der Check läuft dann wie bisher nach dem
     * Namen des Fachs. Nur bei `typ = "fahrzeug"` (Fahrzeug oder Tasche).
     */
    fachplanId: text("fachplan_id").references((): AnySQLiteColumn => fachplaene.id),
    /**
     * IDA-450 — AUS WELCHEM LAGER DIESE EINHEIT NACHGEFÜLLT WIRD. `null` heißt Handlager, das
     * Verhalten vor 0035. Gesetzt ist es heute nur das Bund-Lager (`BUNDLAGER_ID`); gelesen wird es
     * allein über `versorgungslager` (`_lib/lesepfade/lager.ts`), das jeden anderen Wert auf den
     * Handlager zurückführt. Nur bei `typ = "fahrzeug"` (Fahrzeug oder Tasche).
     */
    versorgungslagerId: text("versorgungslager_id").references((): AnySQLiteColumn => lagerorte.id),
  },
  (t) => [
    index("idx_lagerorte_parent").on(t.parentId),
    uniqueIndex("idx_lagerorte_stamm").on(t.stammId).where(sql`${t.stammId} is not null`),
    /**
     * DRK-367 — zwei Schraenke duerfen nicht gleich heissen.
     *
     * ⚠️ NUR KINDER. Die Bedingung `parent_id IS NOT NULL` ist nicht Zierde:
     * die Wurzel und jedes Fahrzeug tragen `parent_id IS NULL`, ein Index ohne
     * sie waere eine Zusage ueber Fahrzeugnamen, die niemand getroffen hat.
     *
     * `lower(trim(...))`, weil „Schrank 1" und „schrank 1 " in einer
     * Auswahlliste genauso wenig zu unterscheiden sind wie zwei gleiche.
     *
     * ⚠️ DERSELBE AUSDRUCK STEHT IN `_lib/schrankName.ts` ALS JS, und er muss
     * zeichengenau derselbe bleiben: SQLites `lower()` ist ASCII-only, also
     * faltet die Probe dort ebenfalls nur ASCII. Eine strengere Probe liesse
     * Altdaten stehen, die sie danach fuer gleich haelt — und kein Rettungsname
     * kaeme mehr durch. `_lib/schrankName.test.ts` misst die Gleichheit gegen
     * echtes SQLite, statt sie zu behaupten.
     */
    uniqueIndex("idx_lagerorte_name_je_parent")
      .on(t.parentId, sql`lower(trim(${t.name}))`)
      .where(sql`${t.parentId} is not null`),
  ],
);

/**
 * IDA-441 — EIN FACHPLAN JE FAHRZEUGTYP („RTW“): die Fächer mit ihrer Lage. Die Einheiten zeigen
 * per `lagerorte.fachplan_id` darauf; gepflegt wird der Plan einmal, nicht je Fahrzeug. Bewusst
 * NICHT an den Bestückungsvorlagen (`fahrzeug_templates`): eine Vorlage sagt, WAS auf ein Fahrzeug
 * gehört, der Fachplan, WO es liegt — und zwei Vorlagen können sich einen Plan teilen.
 */
export const fachplaene = sqliteTable(
  "fachplaene",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    /**
     * IDA-484 — DER EIGENE PLAN GENAU EINER EINHEIT. Gesetzt: nur diese Einheit nutzt ihn; er steht
     * weder in der Liste der gemeinsamen Pläne noch in der Wahl anderer Einheiten. `null` ist der
     * gemeinsame Plan je Fahrzeugtyp. Angelegt aus einem Vorschlag (`_lib/domain/eigenerPlan.ts`).
     */
    einheitId: text("einheit_id").references((): AnySQLiteColumn => lagerorte.id),
    /** IDA-484 — die Zeichnung unter den Fächern der Lagekarte (`_lib/domain/grundriss.ts`). */
    umriss: text("umriss", { enum: ["lang", "kurz", "anhaenger", "abrollbehaelter", "rucksack", "rucksack-offen", "tasche", "tragetasche", "koffer", "ohne"] }).notNull().default("lang"),
  },
  (t) => [
    uniqueIndex("idx_fachplaene_name").on(sql`lower(trim(${t.name}))`),
    uniqueIndex("idx_fachplaene_einheit").on(t.einheitId).where(sql`${t.einheitId} is not null`),
  ],
);

/**
 * IDA-441 — EIN FACH MIT LAGE. Die Lagekarte entsteht nur aus `seite` und `reihenfolge`, der
 * Laufweg seit IDA-476 aus `schritt` (`_lib/domain/laufweg.ts`); gezeichnet wird nichts.
 *
 * ⚠️ `name` IST DER SCHLÜSSEL, ÜBER DEN ALLES ANDERE AUF DAS FACH ZEIGT: `fach_label` an
 * Soll-Positionen, Vorlagen-Positionen, Plomben, BZ-Geräten, Geräten und Flaschen. So steht das
 * Fach auch in jedem gespeicherten Check-Ergebnis, und deshalb gibt es keine zweite Wahrheit in
 * Form einer ID-Spalte daneben. Umbenennen zieht die Labels nach (`_actions/fachplaene.ts`).
 *
 * `reihenfolge` zählt je Seite ab 1: links und rechts von vorn, am Heck von links, innen und
 * tragbar in der Reihenfolge, in der man sie abarbeitet.
 */
export const faecher = sqliteTable(
  "faecher",
  {
    id: text("id").primaryKey(),
    fachplanId: text("fachplan_id").notNull().references(() => fachplaene.id),
    name: text("name").notNull(),
    seite: text("seite", { enum: ["links", "heck", "rechts", "innen", "tragbar"] }).notNull(),
    reihenfolge: integer("reihenfolge").notNull(),
    /**
     * IDA-476 — DIE STELLE IM LAUFWEG, frei geordnet (`_actions/fachplaene.ts`, `faecherOrdnen`).
     * Seite und Reihenfolge sagen seither nur noch, wo das Fach liegt. Migration 0036 hat den alten
     * festen Rundgang als Anfangswert geschrieben; ein neues Fach kommt ans Ende.
     */
    schritt: integer("schritt").notNull().default(0),
    /**
     * IDA-484 — DER KASTEN DES FACHS AUF DER LAGEKARTE, in Rasterfeldern (`GRUNDRISS` in
     * `_lib/domain/grundriss.ts`). Alle vier `null`: noch nicht gezogen, es gilt die Vorgabe aus
     * Seite und Reihenfolge.
     */
    x: integer("x"),
    y: integer("y"),
    breite: integer("breite"),
    hoehe: integer("hoehe"),
    /**
     * IDA-540 — EINE TASCHE IM FAHRZEUG IST EIN FACH MIT EIGENEM UMRISS; `tasche_id` zeigt von ihren
     * Fächern auf sie (`_lib/domain/taschen.ts`). Beides `null`: ein gewöhnliches Fach am Fahrzeug.
     * Der Kasten eines Fachs mit `tasche_id` liegt auf dem Raster der Tasche, nicht des Fahrzeugs.
     */
    umriss: text("umriss", { enum: ["rucksack", "rucksack-offen", "tasche", "tragetasche", "koffer", "ohne"] }),
    tascheId: text("tasche_id").references((): AnySQLiteColumn => faecher.id),
  },
  (t) => [uniqueIndex("idx_faecher_name_je_plan").on(t.fachplanId, sql`lower(trim(${t.name}))`)],
);

export const fahrzeugTemplates = sqliteTable("fahrzeug_templates", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  /** IDA-538: der Fachplan der Vorlage; eine neue Einheit ohne Plan bekommt ihn mit. */
  fachplanId: text("fachplan_id").references((): AnySQLiteColumn => fachplaene.id),
});

export const templatePositionen = sqliteTable(
  "template_positionen",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id").notNull().references(() => fahrzeugTemplates.id),
    fachLabel: text("fach_label").notNull(),
    sort: integer("sort").notNull().default(0),
    // DIESER FK IST DER, DEN DER LOESCHPFAD HEUTE UEBERSIEHT: `pruefeArtikel`
    // zaehlt buchungen, chargen und soll_positionen — nicht template_positionen.
    // Ein Artikel, der nur in einer Vorlage steht, meldet loeschbar: true, und
    // db.delete(artikel) wirft FOREIGN KEY constraint failed (§5.21, Teil 3).
    artikelId: text("artikel_id").notNull().references(() => artikel.id),
    soll: integer("soll").notNull(),
    // IDA-223: der Sync traegt ihn wie `soll` in die Fahrzeugzeilen.
    immerZaehlen: integer("immer_zaehlen", { mode: "boolean" }).notNull().default(false),
    // IDA-247: „OK bis" — wie `soll` im Sync. Regel an `sollPositionen.sollMax`.
    sollMax: integer("soll_max"),
  },
  (t) => [index("idx_template_pos_template").on(t.templateId)],
);

export const artikel = sqliteTable("artikel", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  einheit: text("einheit").notNull(),   // freier String ("Stk.", "Pkg.") — KEIN Enum
  fach: text("fach").notNull(),
  mindestbestand: integer("mindestbestand").notNull().default(0),
  aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
  // UNIX-Sekunden. WIRD BEI JEDEM ZUGANG GENULLT (buchung.ts:42) — der vorherige
  // Wert ist danach unwiederbringlich weg und NICHT rekonstruierbar (§5.5).
  bestelltAt: integer("bestellt_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  // DRK-294. Freitext, `null` heisst „ohne Kategorie" — nie ein Leerstring
  // (`_lib/kategorie.ts`). Ein Artikel ohne Kategorie ist durch keinen
  // Kategorienfilter ausblendbar. Nicht mit `fach` verwechseln: das ist der
  // Lagerplatz im Handlager.
  kategorie: text("kategorie"),
  /**
   * IDA-445 — DIE PACKUNG, in der der Artikel kommt: „Dose" zu `packungMenge` × `einheit`. Beide
   * `null` oder beide gesetzt, `packungMenge` ≥ 2 (`_lib/packung.ts`). Gebucht und gezählt wird
   * weiter in `einheit`; die Packung ist nur die Rechenhilfe „+1 Dose" beim Zählen.
   */
  packungEinheit: text("packung_einheit"),
  packungMenge: integer("packung_menge"),
  /**
   * IDA-476 — DER STAMMPLATZ IM HANDLAGER: Schrank + Ebene + `fach`. Beide `null` heißt „nur das
   * Fach, wie vor 0036“. Gebucht wird weiter je Schrank; eine Charge darf woanders liegen. Der
   * NACHFÜLLPLATZ ist ein optionaler zweiter Platz derselben Form, alle drei `null` = keiner.
   * Gelesen wird über `lagerArtikelDaten` (`_lib/lesepfade/lager.ts`), auch fürs Bund-Lager.
   */
  schrankId: text("schrank_id").references((): AnySQLiteColumn => lagerorte.id),
  ebene: integer("ebene"),
  nachfuellSchrankId: text("nachfuell_schrank_id").references((): AnySQLiteColumn => lagerorte.id),
  nachfuellEbene: integer("nachfuell_ebene"),
  nachfuellFach: text("nachfuell_fach"),
});

/**
 * IDA-450 — LAGERFACH, MINDESTMENGE UND „BESTELLT" EINES ARTIKELS IN EINEM LAGER, DAS NICHT DER
 * HANDLAGER IST (heute das Bund-Lager). Für den Handlager stehen dieselben Angaben weiter an
 * `artikel` (`fach`, `mindestbestand`, `bestellt_at`); dort bleiben sie, weil an ihnen jede
 * Fläche des Handlagers hängt. Eine fehlende Zeile heißt „kein Fach, Mindestmenge 0, nicht
 * bestellt“ — gelesen wird immer über `lagerArtikelDaten` (`_lib/lesepfade/lager.ts`).
 */
export const lagerArtikel = sqliteTable(
  "lager_artikel",
  {
    id: text("id").primaryKey(),
    lagerId: text("lager_id").notNull().references(() => lagerorte.id),
    artikelId: text("artikel_id").notNull().references(() => artikel.id),
    fach: text("fach").notNull().default(""),
    mindestbestand: integer("mindestbestand").notNull().default(0),
    bestelltAt: integer("bestellt_at", { mode: "timestamp" }),
    /** IDA-476 — Stammplatz und Nachfüllplatz wie an `artikel`, für dieses Lager. */
    schrankId: text("schrank_id").references((): AnySQLiteColumn => lagerorte.id),
    ebene: integer("ebene"),
    nachfuellSchrankId: text("nachfuell_schrank_id").references((): AnySQLiteColumn => lagerorte.id),
    nachfuellEbene: integer("nachfuell_ebene"),
    nachfuellFach: text("nachfuell_fach"),
  },
  (t) => [uniqueIndex("idx_lager_artikel_lager_artikel").on(t.lagerId, t.artikelId)],
);

export const chargen = sqliteTable(
  "chargen",
  {
    id: text("id").primaryKey(),
    artikelId: text("artikel_id").notNull().references(() => artikel.id),
    chargenNr: text("chargen_nr").notNull(),
    // "YYYY-MM", Ablauf = LETZTER TAG des Monats. "2099-12" ist der Sentinel fuer
    // „kein Verfall" (_lib/konstanten.ts). Auf NULL umgestellt kippen Ampel,
    // Verfall-Liste und FEFO-Sortierung fuer jede so angelegte Charge.
    verfall: text("verfall").notNull(),
    // Tiebreaker fuer „juengste Charge" UND Zweitsortierung der FEFO-Reihenfolge.
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  },
  // KEIN uniqueIndex auf (artikel_id, chargen_nr, verfall) — siehe Kopfkommentar
  // des Tasks. Der Schaden ist eng (gleicher Verfall ⇒ gleiche Ampel, gleiche
  // FEFO-Prioritaet), und die unbestimmte Reihenfolge loest §5.3.1 ohne Migration.
  (t) => [index("idx_chargen_artikel_verfall").on(t.artikelId, t.verfall)],
);

/**
 * CHARGEN TRAEGT KEINE MENGE. Der Rest einer Charge ist SUM(buchungen.menge) je
 * charge_id, LAGERORT-GESCOPED. Die Scoping-Zeile ist kritisch: ohne sie zaehlte
 * nach der ersten Fahrzeugbuchung derselben Charge der Fahrzeugbestand als
 * Handlager-Rest mit → Phantombestand und falsche FEFO-Verteilung. Wer die
 * N+1-Schleife durch EINE GROUP-BY-Abfrage ersetzt (Entscheidung 7 b, §5.2.4),
 * muss `lagerort_id` im Praedikat behalten.
 */

export const sollPositionen = sqliteTable(
  "soll_positionen",
  {
    // Steht in historischen checks.ergebnis-JSONs (check.ts:102) — nicht neu vergeben.
    id: text("id").primaryKey(),
    fahrzeugId: text("fahrzeug_id").notNull().references(() => lagerorte.id),
    fachLabel: text("fach_label").notNull(),
    sort: integer("sort").notNull().default(0),
    artikelId: text("artikel_id").notNull().references(() => artikel.id),
    soll: integer("soll").notNull(),
    // null = manuell/individuell; gesetzt = aus der Vorlage materialisiert.
    templatePositionId: text("template_position_id").references(() => templatePositionen.id),
    // Manuell abweichend ⇒ der Sync laesst die Zeile in Ruhe.
    ueberschrieben: integer("ueberschrieben", { mode: "boolean" }).notNull().default(false),
    // GRABSTEIN: zaehlt nirgends als Soll, verhindert aber, dass der Sync die
    // Vorlagen-Position wieder anlegt. Wer `entfernt` als „soft delete"
    // missversteht und die Zeilen wegfiltert BEVOR der Sync laeuft, legt sie beim
    // naechsten Sync wieder an (§5.7).
    entfernt: integer("entfernt", { mode: "boolean" }).notNull().default(false),
    // IDA-223: kommt in jeden Kurzcheck, ausserhalb des Stichprobenumfangs
    // (`_lib/domain/stichprobe.ts`). IDA-457: auch neben einer stehenden
    // Plombe im selben Fach — eine Plombe erspart kein Zaehlen.
    immerZaehlen: integer("immer_zaehlen", { mode: "boolean" }).notNull().default(false),
    // IDA-247: „OK bis". `null` = kein Bereich, das Soll ist die Obergrenze.
    // Nachgefuellt wird weiter auf `soll`; erst ueber `sollMax` schlaegt der
    // Check die Entnahmebox vor (`_lib/domain/sollBereich.ts`).
    sollMax: integer("soll_max"),
  },
  (t) => [index("idx_soll_fahrzeug").on(t.fahrzeugId)],
);

export const geraete = sqliteTable(
  "geraete",
  {
    id: text("id").primaryKey(),
    typ: text("typ", { enum: ["medizin", "objekt"] }).notNull(),
    // BYTE-EXAKT, ohne Bereinigung. Die Werte stehen physisch am Geraet, oft
    // herstellergedruckt (EAN_13, EAN_8, ITF) — sie werden nicht normalisiert,
    // nicht getrimmt, nicht grossgeschrieben. nullable + unique: SQLite erlaubt
    // mehrere NULL im UNIQUE.
    // ⚠️ Die Eindeutigkeit UEBER geraete und bz_geraete hinweg lebt ausschliesslich
    // in einer Anwendungspruefung (`pruefeBarcodeFrei`), nicht im Schema.
    barcode: text("barcode").unique(),
    name: text("name").notNull(),
    // DIE EINZIGE ZUORDNUNG — kein Soll-/Vorlagen-Apparat wie bei Artikeln.
    lagerortId: text("lagerort_id").notNull().references(() => lagerorte.id),
    anmerkung: text("anmerkung"),
    mtkFaellig: text("mtk_faellig"),        // "YYYY-MM-DD", nur typ='medizin'
    beschreibung: text("beschreibung"),     // nur typ='objekt'
    ablaufdatum: text("ablaufdatum"),       // "YYYY-MM-DD", nur typ='objekt'
    aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    // IDA-411: der Fahrzeug-Check fragt bei diesem Gerät „Selbsttest bestanden?“ (C3, AED).
    selbsttest: integer("selbsttest", { mode: "boolean" }).notNull().default(false),
    /** IDA-441: das Fach auf der Einheit — Label wie `soll_positionen.fach_label`. Pflicht für neue
     *  und bearbeitete Geräte; `null` nur bei Altdaten, die Verwaltung warnt dann. */
    fachLabel: text("fach_label"),
    /** IDA-447: im Kurzcheck jedes Mal dran (Pflichtgerät), außerhalb der vier im Wechsel. */
    immerPruefen: integer("immer_pruefen", { mode: "boolean" }).notNull().default(false),
    /** IDA-541: die Nummer in HiOrg, freiwillig und ohne Formatprüfung; nicht eindeutig erzwungen. */
    hiorgId: text("hiorg_id"),
  },
  (t) => [index("idx_geraete_lagerort").on(t.lagerortId)],
);

export const buchungen = sqliteTable(
  "buchungen",
  {
    // Zeitlich bedeutungslos, aber DETERMINISTISCH — der Tiebreaker, der aus der
    // Sekundengranularitaet eine totale Ordnung macht (§4.9, §5.14.4).
    id: text("id").primaryKey(),
    // UNIX-Sekunden. SEKUNDENGRANULARITAET IST HIER FACHLICH SICHTBAR: ein
    // Check-Abschluss schreibt Abgleich, Umlagerung und Messungen in einem Rutsch,
    // alle Zeilen teilen dieselbe Sekunde (Falle 3).
    ts: integer("ts", { mode: "timestamp" }).notNull(),
    // `umlagerung` IST TRAGEND und fehlt im Implementierungsplan. Beide Legs einer
    // Verschiebung tragen ihn, damit Bestellvorschlag und Reporting eine interne
    // Verschiebung nicht als Wareneingang oder Verbrauch missdeuten. Ein
    // Enum-Entwurf „nach Plan" verliert ihn — und mit ihm die Netto-Null-
    // Eigenschaft jeder Umlagerung (1:1-Pflicht 15).
    typ: text("typ", { enum: ["zugang", "entnahme", "korrektur", "umlagerung"] }).notNull(),
    artikelId: text("artikel_id").notNull().references(() => artikel.id),
    // NOT NULL — jede Buchung hat eine Charge, notfalls eine Dummy-Charge.
    chargeId: text("charge_id").notNull().references(() => chargen.id),
    lagerortId: text("lagerort_id").notNull().references(() => lagerorte.id),
    menge: integer("menge").notNull(),   // VORZEICHENBEHAFTET: Zugang +, Entnahme −
    quelleTyp: text("quelle_typ", { enum: ["token", "oidc", "system"] }).notNull(),
    // bei token der CODE-KLARTEXT "NNN-NNN", bei oidc der Pocket-ID-`sub`.
    // Ein umkodierter Token-Code macht das gesamte historische Journal namenlos.
    quelleId: text("quelle_id").notNull(),
    // DIE EINZIGE VERBINDUNG zwischen Journalzeile und ausloesendem Vorgang — es
    // gibt KEINEN Fremdschluessel auf `checks`. Die drei Praefixe `check:<id>`,
    // `inventur:<id>`, `entnahme-ziel:<lagerortId>` stehen in historischen Zeilen
    // und sind damit Vertrag (1:1-Pflicht 12).
    referenz: text("referenz"),
    // Das Suchfeld des Journals durchsucht ihn per SQL-LIKE ueber `lb_falte` (§5.13.2).
    kommentar: text("kommentar"),
  },
  (t) => [
    index("idx_buchungen_artikel").on(t.artikelId),
    index("idx_buchungen_charge").on(t.chargeId),
    // Praefix-redundant zu idx_buchungen_ts_id und BLEIBT TROTZDEM STEHEN: die Regel
    // „kein Index wird entfernt" (§4.14) ist die Bedingung dafuer, dass der
    // Schema-Diff aus §4.3 einen abschliessenden Erwartungswert hat.
    index("idx_buchungen_ts").on(t.ts),
    // S3, neu: deterministische Journalsortierung ORDER BY ts DESC, id DESC. Macht
    // ein spaeteres Keyset-Nachladen zur Query-Aenderung statt zur Migration.
    index("idx_buchungen_ts_id").on(t.ts, t.id),
    // S3, neu: traegt bestandJeArtikelImBereich und restJeChargeImBereich (§5.2.4) —
    // eine Ortsmenge, alle Artikel. Ohne ihn ist das ein Full-Scan.
    index("idx_buchungen_lagerort_artikel").on(t.lagerortId, t.artikelId),
    // S3, neu: deckend fuer restJeChargeFuerArtikelImBereich/…AnOrt —
    // die Schreibseite (FEFO, Korrektur), die mit artikel_id FUEHREND filtert.
    // ⚠️ NICHT redundant zum vorigen: sie unterscheiden sich in der fuehrenden
    // Spalte, und genau daran entscheidet SQLite, ob ein Index fuer eine
    // WHERE-Klausel taugt.
    index("idx_buchungen_artikel_lagerort_charge").on(t.artikelId, t.lagerortId, t.chargeId),
  ],
);

export const checks = sqliteTable(
  "checks",
  {
    id: text("id").primaryKey(),   // steckt als `check:<id>` in buchungen.referenz
    fahrzeugId: text("fahrzeug_id").notNull().references(() => lagerorte.id),
    // S1: bekommt den Drizzle-Enum. Wirkung auf die Datenbank: KEINE —
    // SQLite-`text({enum})` erzeugt keinen CHECK.
    quelleTyp: text("quelle_typ", { enum: ["token", "oidc", "system"] }).notNull(),
    quelleId: text("quelle_id").notNull(),
    startedAt: integer("started_at", { mode: "timestamp" }).notNull(),
    // NULL = offener Check. Heute nie erzeugt (check.ts schreibt startedAt und
    // completedAt in EINEM Insert), aber das Schema sieht die Bauform ausdruecklich
    // vor — GENAU DESHALB bekommt `checks` keinen UPDATE-Trigger (§4.4).
    completedAt: integer("completed_at", { mode: "timestamp" }),
    // JSON-String, ZWEI INKOMPATIBLE FORMATE, beide bleiben lesbar (§4.10):
    //   V1 = Array je Element { fehlt?, gebucht? }, erkannt an Array.isArray
    //   V2 = Objekt { positionen, artikel, geraete, flaschen, verfall }
    // Feldnamen im V2-Format sind NICHT umbenennbar — sonst wird jede historische
    // Auswertung stumm 0.
    ergebnis: text("ergebnis"),
  },
  // S3, neu: checkHistorie filtert nach fahrzeug_id und sortiert nach completed_at.
  // `checks` hat heute KEINEN EINZIGEN Index ausser dem Primaerschluessel.
  (t) => [index("idx_checks_fahrzeug_completed").on(t.fahrzeugId, t.completedAt)],
);

/**
 * Die Kompensation, die man beim Aufraeumen zerstoert (§4.11).
 *
 * Bei diff > 0 waehlt `korrekturAufLagerort` die JUENGSTE Charge des Artikels OHNE
 * JEDEN LAGERORTBEZUG und legt notfalls eine Dummy-Charge "Korrektur"/"2099-12" an.
 * Der Fahrzeug-Check bucht Fahrzeugbestand also auf eine Charge, die nie im Fahrzeug
 * lag. Fuer die Frage „wann laeuft das Zeug im Fahrzeug ab?" zaehlt nur, was auf der
 * Packung steht — und das steht HIER.
 *
 * ⚠️ WER DAS VERFALL-FELD IM ZAEHL-SCHRITT BEIM ANTD-NEUBAU ALS REDUNDANT STREICHT
 * („die Charge hat doch einen Verfall"), ZERSTOERT DIESE KOMPENSATION LAUTLOS. Die
 * Fahrzeug-Verfallsampel haengt danach an einer geratenen Charge, und kein Gate wird
 * rot (Falle 9).
 *
 * KEIN Trigger: die Tabelle ist Ist-Zustand, kein Nachweis. Der Upsert ueberschreibt,
 * ein leerer Wert LOESCHT die Zeile.
 *
 * ⚠️ `lagerort_id` IST NICHT MEHR ZWANGSLAEUFIG EINE EINHEIT (DRK-377). Bis dahin
 * galt „ohne aktive Sollposition kein pflegbarer Verfall" fuer die ganze Tabelle, und
 * daran scheiterte die Entnahmebox: sie hat ausdruecklich kein Soll und konnte einen
 * gemeldeten Verfall deshalb gar nicht tragen — eine Meldung ging beim Umbuchen
 * entweder verloren oder blieb an einer leeren Einheit stehen. Die Bindung ans Soll
 * ist seither eine Auflage der PFLEGE (`verfallSetzen`, der Check) und keine der
 * ZEILE; `bereinigeVerfallOhneAktivesSoll` fasst nur noch Einheiten an. Wer hier
 * wieder „nur Fahrzeuge" hineinliest und danach filtert, macht abgelaufenes Material
 * in der Kiste unsichtbar.
 */
export const lagerortVerfall = sqliteTable(
  "lagerort_verfall",
  {
    id: text("id").primaryKey(),
    lagerortId: text("lagerort_id").notNull().references(() => lagerorte.id),
    artikelId: text("artikel_id").notNull().references(() => artikel.id),
    verfall: text("verfall").notNull(),   // "YYYY-MM", streng ueber MONAT_REGEX
    erfasstAt: integer("erfasst_at", { mode: "timestamp" }).notNull(),
    quelleTyp: text("quelle_typ", { enum: ["token", "oidc", "system"] }).notNull(),
    quelleId: text("quelle_id").notNull(),
    // DRK-377, seit DRK-404 STILLGELEGT: wird weder geschrieben noch gelesen —
    // die Box fragt beim Einraeumen nach dem Datum, es gibt nichts mehr zu
    // verwaisen (`schreibpfade/lagerortVerfall.ts`). Append-only, daher bleibt sie.
    verwaist: integer("verwaist", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [uniqueIndex("idx_lagerort_verfall_ort_artikel").on(t.lagerortId, t.artikelId)],
);

/**
 * IDA-412 — DER GEMELDETE VERFALL JE FACH (Soll-Position).
 *
 * Das Detail UNTER `lagerort_verfall`: liegt ein Artikel in zwei Fächern, trägt jedes sein Datum.
 * `lagerort_verfall` bleibt das früheste Datum je Artikel und Einheit, und alles, was warnt, liest
 * weiter dort. Wer hier schreibt, zieht die Einheitszeile nach (`_lib/schreibpfade/fachVerfall.ts`).
 *
 * ⚠️ EIN ARTIKELWEITER SCHREIBWEG (Verwaltung, Aussondern, Mitwandern) VERWIRFT DAS DETAIL dieses
 * Artikels an dieser Einheit: er sagt etwas über alle Fächer zugleich, und ein stehengebliebenes
 * Fachdatum widerspräche ihm. Ein Fach ohne Zeile zeigt das Datum der Einheit.
 */
export const fachVerfall = sqliteTable(
  "fach_verfall",
  {
    id: text("id").primaryKey(),
    sollPositionId: text("soll_position_id").notNull()
      .references(() => sollPositionen.id, { onDelete: "cascade" }),
    verfall: text("verfall").notNull(),   // "YYYY-MM", streng ueber MONAT_REGEX
    erfasstAt: integer("erfasst_at", { mode: "timestamp" }).notNull(),
    quelleTyp: text("quelle_typ", { enum: ["token", "oidc", "system"] }).notNull(),
    quelleId: text("quelle_id").notNull(),
  },
  (t) => [uniqueIndex("idx_fach_verfall_position").on(t.sollPositionId)],
);

export const bzGeraete = sqliteTable(
  "bz_geraete",
  {
    id: text("id").primaryKey(),
    // byte-exakt; kreuz-eindeutig mit geraete.barcode NUR per Anwendungspruefung.
    barcode: text("barcode").unique(),
    name: text("name").notNull(),
    lagerortId: text("lagerort_id").notNull().references(() => lagerorte.id),
    streifenLot: text("streifen_lot"),
    level1Label: text("level1_label"),
    level1Min: integer("level1_min"),     // Referenzbereich, bar-frei (reine Zahl)
    level1Max: integer("level1_max"),
    level2Label: text("level2_label"),
    level2Min: integer("level2_min"),
    level2Max: integer("level2_max"),
    aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    /**
     * DRK-311 — DER AUFMERKSAMKEITSHINWEIS. ⚠️ DER TEXT *IST* DER ZUSTAND:
     * `null` heisst „keine Beachtung noetig", ein Text heisst „gelber Status,
     * und zwar mit DIESEM Satz". Es gibt bewusst kein zweites Boolean daneben —
     * zwei Felder koennten sich widersprechen (`beachtung = true` ohne Text
     * ergaebe genau den Zustand, den das Ticket ausschliesst: eine gelbe Farbe
     * ohne verstaendlichen Hinweis), und niemand kaeme dahinter, welches der
     * beiden recht hat.
     *
     * ⚠️ KEINE ABLEITUNG AUS `bz_kontrollen.kommentar` (Gespraechsnotiz DRK-311:
     * „Nicht jede Bemerkung automatisch als Warnung interpretieren"). Der
     * Hinweis steht nur da, wenn ein Mensch ihn gesetzt hat — die Bemerkung
     * einer Kontrolle bleibt eine Bemerkung.
     *
     * ⚠️ AM GERAET, NICHT AN DER KONTROLLE, und das ist die Entscheidung dieser
     * Spalte. `bz_kontrollen` ist append-only (0002): dort waere der Hinweis
     * nicht mehr aufzuheben, ohne eine Kontrolle zu erfinden, die niemand
     * durchgefuehrt hat. Beachtung ist Ist-Zustand des Geraets, kein Nachweis.
     *
     * ⚠️ WER SIE WANN GESETZT HAT, BEANTWORTET NICHT DER UPDATE-TRIGGER
     * (Reviewrunde 3). Der schreibt `action: "update"`, `objectType:
     * "bz_geraete"` — ununterscheidbar von einer Namensaenderung, und das
     * Ereignisschema traegt keine Spaltenliste. Die Frage beantwortet ein
     * AUSDRUECKLICHES Ereignis `bz_beachtung`, das `_actions/bz.ts` schreibt.
     * Ohne das waere die Entscheidung oben nicht zu halten gewesen.
     */
    beachtungHinweis: text("beachtung_hinweis"),
    /** Seit wann der Hinweis steht. Bleibt beim BEARBEITEN des Textes stehen —
     *  die Aufmerksamkeit begann, als sie gesetzt wurde, nicht als jemand den
     *  Satz umformuliert hat (`_actions/bz.ts#beachtungSetzen`). */
    beachtungSeit: integer("beachtung_seit", { mode: "timestamp" }),
    /** IDA-433: das Fach auf der Einheit — Label wie `soll_positionen.fach_label`, kein
     *  Fremdschlüssel (dieselbe Lesart wie `plomben.fach_label`). `null` = kein Fach angegeben. */
    fachLabel: text("fach_label"),
    /** IDA-541: wie `geraete.hiorgId`. */
    hiorgId: text("hiorg_id"),
  },
  (t) => [index("idx_bz_geraete_lagerort").on(t.lagerortId)],
);

/**
 * MIT TRIGGERN (S2, in 0002_bz_kontrollen_append_only.sql).
 *
 * Entscheidung 5 faellt auf (c): Trigger auf bz_kontrollen, NICHT auf o2_messungen.
 * Die Tabelle ist ein Medizinprodukte-Nachweis; die Append-only-Zusage steht heute
 * nur als Kommentar. Geprueft, dass nichts bricht: im gesamten Alt-Repo gibt es
 * null Treffer fuer delete(bzKontrollen)/update(bzKontrollen), und der Hard-Delete
 * eines BZ-Geraets ist bereits gesperrt, sobald eine Kontrolle existiert.
 */
export const bzKontrollen = sqliteTable(
  "bz_kontrollen",
  {
    id: text("id").primaryKey(),
    geraetId: text("geraet_id").notNull().references(() => bzGeraete.id),
    ts: integer("ts", { mode: "timestamp" }).notNull(),
    quelleTyp: text("quelle_typ", { enum: ["oidc", "token", "system"] }).notNull(),
    quelleId: text("quelle_id").notNull(),
    level1Wert: integer("level1_wert"),
    level1ImBereich: integer("level1_im_bereich", { mode: "boolean" }),
    level2Wert: integer("level2_wert"),
    level2ImBereich: integer("level2_im_bereich", { mode: "boolean" }),
    kompresseVerfall: text("kompresse_verfall"),   // "YYYY-MM"
    sticks: integer("sticks").notNull().default(0),
    lanzetten: integer("lanzetten").notNull().default(0),
    batterieGewechselt: integer("batterie_gewechselt", { mode: "boolean" }).notNull().default(false),
    kommentar: text("kommentar"),
    bestanden: integer("bestanden", { mode: "boolean" }).notNull(),
    // ROHER JSON-STRING — NICHT RE-SERIALISIEREN. Er entsteht als JSON.stringify
    // ueber sieben Schluessel in DIESER Reihenfolge: streifenLot, level1Label,
    // level1Min, level1Max, level2Label, level2Min, level2Max. Ein Import, der ihn
    // parst und neu serialisiert, VERAENDERT EINEN NACHWEIS — Schluesselreihenfolge
    // und Zahlenformat sind nicht garantiert stabil. Der Wert wandert byte-fuer-byte.
    // Der Paritaetscheck faengt das nur, wenn er den Rohwert vergleicht.
    // ⚠️ Nachgeprueft: die Spalte wird heute GESCHRIEBEN und NIRGENDS GELESEN;
    // §5.11 macht sie sichtbar, statt sie zu streichen.
    refSnapshot: text("ref_snapshot"),
    /**
     * IDA-379 — DER STORNO-VERMERK. Eine Fehleingabe wird nicht geloescht,
     * sondern storniert: die Zeile bleibt als Nachweis lesbar und zaehlt
     * nirgends mehr (Faelligkeit, Akku, letzte Kontrolle). Der Riegel aus 0002
     * laesst seit 0025 genau EIN Update zu — beide Spalten von NULL auf gesetzt,
     * alles andere unveraendert. `storniertVon` ist die OIDC-`sub`.
     */
    storniertAt: integer("storniert_at", { mode: "timestamp" }),
    storniertVon: text("storniert_von"),
  },
  (t) => [index("idx_bz_kontrollen_geraet_ts").on(t.geraetId, t.ts)],
);

export const o2Flaschen = sqliteTable(
  "o2_flaschen",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    lagerortId: text("lagerort_id").notNull().references(() => lagerorte.id),
    groesseLiter: integer("groesse_liter"),
    // bar; Bezugsgroesse der Fuellstandsampel. Wandert zusaetzlich als Snapshot ins
    // Check-Ergebnis, damit der Fuellstand rekonstruierbar bleibt, wenn die Flasche
    // umkonfiguriert oder geloescht wird. Fehlt der Snapshot in einem Altcheck, wird
    // der Wert NICHT geraten (§5.12 ersetzt den heutigen ?? 200-Rueckfall).
    nennfuelldruckBar: integer("nennfuelldruck_bar").notNull().default(200),
    // % vom Nennfuelldruck, ab dem der Wechselhinweis erscheint (DRK-308). Die
    // Einheit steht im Namen (§10.1) und ist PROZENT, nicht bar: „25 % / 50 bar"
    // aus der Gespraechsnotiz ist EIN Grenzwert in zwei Einheiten, und die zwei
    // Zahlen fallen nur bei Nennfuelldruck 200 zusammen. Als Prozentwert skaliert
    // die Regel ueber `nennfuelldruck_bar` je Flasche mit; als bar-Wert taete sie
    // es nicht. Vorbelegung 25 = das Verhalten vor DRK-308.
    wechselAbProzent: integer("wechsel_ab_prozent").notNull().default(25),
    aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    /** IDA-441: das Fach auf der Einheit („O2 links“), Regel wie `geraete.fach_label`. */
    fachLabel: text("fach_label"),
    /**
     * IDA-448: Verfall der Flasche, die GERADE an diesem Platz steht („YYYY-MM“, vom Etikett).
     * `null` = noch nicht erfasst. Der Check trägt es ein, solange es fehlt, und ersetzt es beim
     * Tausch; die Verwaltung kann es im Formular korrigieren.
     */
    verfall: text("verfall"),
  },
  (t) => [index("idx_o2_flaschen_lagerort").on(t.lagerortId)],
);

/**
 * OHNE TRIGGER — und das ist entschieden, nicht vergessen (Entscheidung 5 c).
 *
 * Der Sauerstoff-Schritt des Fahrzeug-Checks ist auf den Nennfuelldruck VORBELEGT,
 * und beim Abschluss werden ausnahmslos ALLE Flaschen des Standorts gesendet. Wer
 * den Schritt durchklickt, erzeugt einen positiv aussehenden, fachlich wertlosen
 * Messwert. Eine solche Zeile faellt in keinen der zwei Zweige aus §5.12 („auffaellig"
 * / „nicht bewertbar"): sie sieht plausibel aus und zaehlt als bewertet. Der Entwurf
 * erzeugt also selbst den Bedarf an Loeschbarkeit, den ein Trigger hier wegnaehme.
 *
 * `_db/append-only.test.ts` behauptet die Gegenprobe ausdruecklich — ohne sie ist
 * der Unterschied zwischen „bewusst offen gelassen" und „vergessen" nicht lesbar.
 */
export const o2Messungen = sqliteTable(
  "o2_messungen",
  {
    id: text("id").primaryKey(),
    flascheId: text("flasche_id").notNull().references(() => o2Flaschen.id),
    ts: integer("ts", { mode: "timestamp" }).notNull(),
    druckBar: integer("druck_bar").notNull(),
    quelleTyp: text("quelle_typ", { enum: ["oidc", "token", "system"] }).notNull(),
    quelleId: text("quelle_id").notNull(),
    kommentar: text("kommentar"),
  },
  (t) => [index("idx_o2_messungen_flasche_ts").on(t.flascheId, t.ts)],
);

/**
 * IDA-222 — die Plomben einer Einheit (Medizinkoffer, Notfallrucksack …).
 *
 * Eine Plombe bezeugt, dass ein Behaelter seit dem letzten Vollcheck nicht
 * geoeffnet wurde. Der Kurzcheck liest sie ab und meldet eine offene; der
 * Vollcheck setzt sie neu. IDA-457: sie erspart KEIN Zaehlen (`_lib/plombe.ts`).
 *
 * STAMMDATEN MIT IST-ZUSTAND, KEIN NACHWEIS: `nummer` und `gesetzt_at` tragen
 * die ZULETZT gesetzte Plombe und werden ueberschrieben. Was bei welchem Check
 * abgelesen oder gesetzt wurde, steht im `checks.ergebnis` dieses Checks — dort
 * ist es eine Momentaufnahme und bleibt.
 *
 * ⚠️ `fach_label` IST TEXT, KEIN FREMDSCHLUESSEL. Die Soll-Bestueckung kennt
 * Faecher nur als `soll_positionen.fach_label` derselben Einheit. Seit IDA-457
 * sagt das Label NUR, wo der Behaelter liegt (im Check steht die Plombe als
 * erste Zeile dieses Fachs); was daneben im Fach liegt, ist nicht verplombt.
 * Benennt die Verwaltung das Fach um, steht die Plombe im Check unter ihrem
 * alten Label als eigenes Fach. `null` heisst „kein Fach".
 *
 * `nummer` `null` heisst „noch nie gesetzt" oder „offen gemeldet"; die
 * Verwaltung sieht sie dann unter den Faelligkeiten.
 */
export const plomben = sqliteTable(
  "plomben",
  {
    id: text("id").primaryKey(),
    lagerortId: text("lagerort_id").notNull().references(() => lagerorte.id),
    bezeichnung: text("bezeichnung").notNull(),
    fachLabel: text("fach_label"),
    nummer: text("nummer"),
    gesetztAt: integer("gesetzt_at", { mode: "timestamp" }),
    aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
    sortierung: integer("sortierung").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  },
  (t) => [index("idx_plomben_lagerort").on(t.lagerortId)],
);

export const tokens = sqliteTable(
  "tokens",
  {
    // Steckt im jose-Cookie JEDER laufenden Helfer-Sitzung — nicht neu vergeben.
    id: text("id").primaryKey(),
    /**
     * DRK-406 — DER ORT, DEM DIESER CODE GEHOERT. `null` heisst „Altbestand":
     * ein von Hand angelegtes Kaertchen, das keiner Karte zugeordnet ist.
     *
     * ⚠️ SIE IST NICHT `ziel_id`, und die Verwechslung kostet den Handlager.
     * `ziel_id` sagt, WO JEMAND LANDET (polymorph, je nach `ziel_typ`); `ort_id`
     * sagt, AN WELCHER KARTE DER CODE KLEBT. Fuer eine Einheit fallen beide
     * zusammen, fuer den Handlager gerade nicht: dessen Code traegt
     * `ort_id = 'handlager'` bei `ziel_typ = null`, weil die Landung die
     * Artikelliste ist und nicht „der Ort Handlager".
     *
     * ⚠️ AN EINER GESPERRTEN ZEILE BLEIBT SIE STEHEN. Zuruecksetzen heisst:
     * alte Zeile sperren, neue daneben — die alte `ort_id` ist danach die
     * einzige Auskunft darueber, an welcher Karte ein gesperrter Code einmal
     * hing. Genau die braucht man, wenn jemand mit einem alten Foto auftaucht.
     */
    ortId: text("ort_id").references(() => lagerorte.id),
    // "NNN-NNN", sechs Ziffern MIT Bindestrich. Der Bindestrich ist Teil des
    // gespeicherten Werts, nicht der Anzeige; die Suche ist exakt. Der Code ist
    // zugleich QR-Nutzlast, Gate-Eingabe UND Anzeigeschluessel im Journal — er darf
    // beim Import unter keinen Umstaenden umkodiert oder normalisiert werden.
    code: text("code").notNull().unique(),
    // Der Anzeigename im Journal — der Code allein sagt niemandem etwas.
    label: text("label").notNull(),
    /**
     * TOTE SPALTE, 1:1 ERHALTEN. Belegt: createToken schreibt sie nicht, redeemToken
     * liest sie nicht, einziger Leser im ganzen src/ ist ein Loeschzaehler, der
     * dauerhaft auf 0 steht. Ein nicht zurueckgebauter Planrest.
     *
     * SIE WIRD TROTZDEM NICHT GESTRICHEN: „kein Produktionspfad schreibt sie" ist eine
     * CODE-Aussage, und die produktive Tabelle steht nicht im Repo. Eine weggelassene
     * Spalte macht einen vorhandenen Wert unwiederbringlich, und der Import hat keinen
     * zweiten Versuch. Der Loeschzaehler wechselt stattdessen auf `ziel_id` (§5.21).
     */
    scopeLagerortId: text("scope_lagerort_id").references(() => lagerorte.id),
    zielTyp: text("ziel_typ", { enum: ["fahrzeug", "artikel"] }),
    // BEWUSST POLYMORPH, OHNE FK: je nach zielTyp eine lagerorte.id oder eine artikel.id.
    // ⚠️ Waisenrisiko — ein ziel_id kann auf eine geloeschte Zeile zeigen. Runbook:
    // vor dem Cutover pruefen; Treffer sind laminierte Kaertchen, die ins Leere zeigen.
    zielId: text("ziel_id"),
    /**
     * DER EINZIGE WIDERRUF, DEN ES GIBT — und die schaerfste Import-Zusage dieser
     * Tabelle. Ein Import, der alles als aktiv anlegt, reaktiviert stillschweigend
     * jeden gesperrten Code — und zwar genau die, die gesperrt wurden, weil ein
     * laminiertes Kaertchen verschwunden ist (1:1-Pflicht 5).
     */
    aktiv: integer("aktiv", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    // OIDC-`sub` des ausstellenden Kontos. Reines Auditfeld — kein Leser im ganzen Repo.
    createdBy: text("created_by").notNull(),
    // NULL = „nie eingeloest". Reines Anzeigefeld, OHNE Einfluss auf Gueltigkeit und
    // (nach Entscheidung 8-F) auch ohne Einfluss auf Loeschbarkeit. Wandert vollstaendig mit.
    lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
    /**
     * DRK-406 — SEIT WANN DIESER CODE VERBRANNT IST. Gesetzt, wo ein Code
     * dauerhaft aus dem Verkehr geht: beim Zuruecksetzen einer Ortskarte
     * (`_lib/schreibpfade/ortCodes.ts`, `setzeOrtCodeNeu`) und beim Loeschen
     * der Einheit, an der er hing (`_actions/loeschen.ts`). `null` heisst
     * „nie ersetzt" — jeder Altbestand, jeder aktive Code.
     *
     * ⚠️ SIE IST DER RIEGEL GEGEN DAS REAKTIVIEREN, und sie existiert, weil
     * `ort_id` ihn nicht tragen kann. Beim Loeschen einer Einheit MUSS
     * `ort_id` geleert werden (Fremdschluessel); ohne eine zweite Spur waeren
     * die gesperrten Codes danach von Altbestand nicht zu unterscheiden — und
     * der darf reaktiviert werden.
     *
     * ⚠️ SIE IST NICHT „gesperrt". `aktiv = false` ist ruecknehmbar und soll es
     * fuer den Altbestand bleiben; `ersetzt_am` ist es nicht. Die beiden zu
     * verschmelzen naehme der Betreiberin entweder das Zuruecknehmen am
     * laminierten Kaertchen oder die Dauerhaftigkeit am Ortscode.
     */
    ersetztAm: integer("ersetzt_am", { mode: "timestamp" }),
  },
  /**
   * DRK-406 — „GENAU EIN AKTIVER CODE JE ORT" STEHT IN DER DATENBANK, nicht
   * nur im Schreibpfad. Beide Bedingungen tragen: `ort_id is not null` laesst
   * den Altbestand in Ruhe, `aktiv = 1` laesst das Zuruecksetzen zu — ohne sie
   * schluege der Index beim zweiten Zuruecksetzen gegen die gesperrte
   * Vorgaengerzeile an, mit einer Meldung, die nach einem Fehler klingt und
   * keiner waere.
   */
  (t) => [
    uniqueIndex("idx_tokens_ort_aktiv")
      .on(t.ortId)
      .where(sql`${t.ortId} is not null and ${t.aktiv} = 1`),
  ],
);

/**
 * Reine Nachschlagetabelle fuer die ANZEIGE. `quelleAufloeser` laedt sie einmal je
 * Request und loest oidc → users.name, sonst email, sonst die ROHE ID auf.
 *
 * ⚠️ `select count(*) from users` ist KEINE Personenzahl — das gilt vor wie nach der
 * Bereinigung und gehoert in jede Oberflaeche, die die Zahl anzeigen will. Bis
 * f2b515b (29.07.2026) schrieb die Alt-App hier den Auth.js-`user.id`, also eine
 * ZUFALLS-UUID PRO ANMELDUNG; der Freeze liegt fuenf Tage spaeter. Fast jede Zeile
 * des Altbestands ist deshalb auf eine Waise geschluesselt. DAS JOURNAL IST HEIL —
 * dort stand immer der echte `sub`; verseucht ist ausschliesslich diese Tabelle.
 *
 * Es gibt KEINE Zuordnungstabelle alt_sub → neu_sub und es wird keine geben (§4.13):
 * die Kennung wird nirgends gefiltert, gruppiert oder aggregiert, nur angezeigt —
 * beide Kennungsraeume duerfen als Primaerschluessel DERSELBEN Tabelle koexistieren.
 * Gemessen ist ohnehin, dass die Pocket-ID-Instanz `subject_types_supported:
 * ["public"]` fuehrt, der `sub` also ueber beide OIDC-Clients identisch ist.
 *
 * KEIN UNIQUE auf `email` — er wuerde den zweiten Login zum Fehler machen.
 */
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),   // der OIDC-`sub`
  name: text("name"),
  email: text("email"),
  lastLoginAt: integer("last_login_at", { mode: "timestamp" }),
});

/**
 * DRK-294 — die Kategorien, die eine Person in „Artikel & Bestand" ausgeblendet hat.
 *
 * `kategorie` ist der GEFALTETE Schluessel (`kategorieSchluessel`), nicht die
 * Schreibweise am Artikel. Eine Zeile, zu der kein Artikel mehr passt, ist
 * harmlos: sie blendet nichts aus und erscheint nirgends.
 *
 * `userId` kommt IMMER aus der Sitzung (`requireLagerbuchAdmin().sub`), nie aus
 * einer Eingabe — sonst liest und schreibt jeder die Auswahl eines anderen. Der
 * Fremdschluessel haelt, weil `requireLagerbuchAdmin` die `users`-Zeile vorher
 * anlegt (`merkeNutzer`, §4.13).
 */
export const ausgeblendeteKategorien = sqliteTable(
  "ausgeblendete_kategorien",
  {
    userId: text("user_id").notNull().references(() => users.id),
    kategorie: text("kategorie").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kategorie] })],
);

/**
 * DRK-299 — ein Inventurlauf. APPEND-ONLY (0006). Die `id` steht als
 * `inventur:<id>` in `buchungen.referenz`; das Praefix bleibt Vertrag
 * (1:1-Pflicht 12), nur hat die ID jetzt einen Datensatz.
 *
 * `umfang` ist der Filter ZUM ZEITPUNKT DES ABSCHLUSSES, als JSON
 * `{ kategorien: string[]; faecher: string[] }`, `null` = ohne Auswahl. Er ist
 * BESCHREIBEND: gebucht werden alle angefassten Positionen, auch ausgeblendete.
 */
export const inventuren = sqliteTable("inventuren", {
  id: text("id").primaryKey(),
  ts: integer("ts", { mode: "timestamp" }).notNull(),
  quelleTyp: text("quelle_typ", { enum: ["token", "oidc", "system"] }).notNull(),
  quelleId: text("quelle_id").notNull(),
  kommentar: text("kommentar").notNull(),
  umfang: text("umfang"),
  /**
   * IDA-379 (0024) — Artikel des Umfangs, die beim Abschluss erfasst waren, und
   * alle Artikel des Umfangs. Beide `null` bei Laeufen davor: ob die vollstaendig
   * waren, ist nicht belegt.
   */
  erfasst: integer("erfasst"),
  gesamt: integer("gesamt"),
});

/**
 * DRK-299 — jede ANGEFASSTE Position eines Laufs, auch ohne Abweichung.
 * `chargeId === null` heisst „je Artikel gezaehlt". `erwartet` ist der
 * LIVE-Bestand in der Transaktion (Artikel: Handlager-Bestand; Charge: deren
 * Handlager-Rest), nicht der Seitenstand. Die Differenz wird abgeleitet.
 */
export const inventurPositionen = sqliteTable(
  "inventur_positionen",
  {
    id: text("id").primaryKey(),
    inventurId: text("inventur_id").notNull().references(() => inventuren.id),
    artikelId: text("artikel_id").notNull().references(() => artikel.id),
    chargeId: text("charge_id").references(() => chargen.id),
    erwartet: integer("erwartet").notNull(),
    gezaehlt: integer("gezaehlt").notNull(),
  },
  (t) => [index("idx_inventur_positionen_lauf").on(t.inventurId)],
);

/**
 * IDA-298 — EIN GEMELDETER MANGEL an einem Ort (Schrank, Fahrzeug, Tasche). Helfer melden ihn nach dem
 * Scan des Ortsetiketts, die Verwaltung erledigt ihn (`/verwaltung/maengel`).
 *
 * `punkte` speichert die angehakten Punkte als TEXT, wie sie auf dem Bildschirm standen, nicht als
 * Schlüssel: ändert sich die feste Checkliste (`_lib/maengel/checkliste.ts`), liest sich eine alte
 * Meldung trotzdem noch so, wie sie abgegeben wurde.
 *
 * `fotos` ist die ANZAHL, nicht eine Liste von Pfaden: die Dateien heißen `<id>-<n>.jpg`, und ein Pfad
 * entsteht nur aus der geprüften `id` (`_lib/maengel/fotos.ts`).
 *
 * `gemeldet_at` vermerkt den Sofort-Push über „Was steht an" (IDA-297) und ist darum nicht auditiert
 * (`core/audit/catalog.ts`).
 */
export const maengel = sqliteTable(
  "maengel",
  {
    id: text("id").primaryKey(),
    lagerortId: text("lagerort_id").notNull().references(() => lagerorte.id),
    punkte: text("punkte", { mode: "json" }).$type<string[]>().notNull(),
    beschreibung: text("beschreibung"),
    /** Freiwillig, für Rückfragen. Steht nie im Push. */
    melderName: text("melder_name"),
    quelleTyp: text("quelle_typ", { enum: ["token", "oidc"] }).notNull(),
    quelleId: text("quelle_id").notNull(),
    fotos: integer("fotos").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    gemeldetAt: integer("gemeldet_at", { mode: "timestamp" }),
    erledigtAt: integer("erledigt_at", { mode: "timestamp" }),
    /** OIDC-`sub` der Person, die erledigt hat. */
    erledigtVon: text("erledigt_von"),
    erledigtVermerk: text("erledigt_vermerk"),
    /** IDA-377: das Gerät, um das es geht — gesetzt, wenn der Fahrzeug-Check es als fehlend oder defekt meldet. */
    geraetId: text("geraet_id").references(() => geraete.id),
    /** IDA-377: der Check, aus dem der Mangel stammt; `null` bei einer Meldung von Hand. */
    checkId: text("check_id"),
  },
  (t) => [
    index("idx_maengel_lagerort").on(t.lagerortId),
    index("idx_maengel_offen").on(t.erledigtAt, t.createdAt),
    index("idx_maengel_geraet").on(t.geraetId),
  ],
);
