export { auditOutbox } from "@/core/audit/_db/schema";
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { nanoid } from "nanoid";

export const services = sqliteTable("services", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  url: text("url").notNull(),
  iconUrl: text("icon_url"),
  category: text("category"),
  tags: text("tags", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  requiredGroups: text("required_groups", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  isPublic: integer("is_public", { mode: "boolean" }).notNull().default(true),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  openInNewTab: integer("open_in_new_tab", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

export type Service = typeof services.$inferSelect;
export type NewService = typeof services.$inferInsert;

/**
 * Schlüssel/Wert für Portal-Einstellungen. Heute genau ein Schlüssel:
 * `ansprechpartner` — der Kontakt, den der Leerzustand nennt, wenn jemand für
 * nichts freigeschaltet ist. Eine Tabelle statt einer env-Variable, weil sonst
 * jede Änderung einen Deploy kostet und die Person, die den Kontakt kennt, die
 * Portal-Verwaltung ist.
 */
export const einstellungen = sqliteTable("portal_einstellungen", {
  schluessel: text("schluessel").primaryKey(),
  wert: text("wert").notNull(),
});

export type Einstellung = typeof einstellungen.$inferSelect;

/**
 * „WAS STEHT AN" AUFS TELEFON, JE PERSON (IDA-297). Jede Person, die es einrichtet, bekommt ein
 * EIGENES ntfy-Thema (`thema`, Zufallsname hinter dem Präfix aus `SUITE_FAELLIG_NTFY_PRAEFIX`) und
 * wählt, welche Arten darin stehen.
 *
 * `abgewaehlt` statt „angewählt": eine Art, die später dazukommt (etwa eine neue Quelle), ist für alle
 * Bestehenden sofort an. Schlüssel `<modul>:<art>`, siehe `portal/_lib/faelligkeiten/auswahl.ts`.
 *
 * `gruppen` ist nur der Stand beim letzten Besuch der Seite — der wöchentliche Versand fragt Pocket ID
 * (`personenGruppen.ts`) und nimmt diesen Stand nur, wo kein Verzeichnis eingerichtet ist (lokal).
 *
 * `gesendeteWoche` je Person statt einmal fürs Portal: scheitert der Versand an eine Person, bekommen
 * die anderen ihre Nachricht beim nächsten Schritt nicht ein zweites Mal.
 */
export const faelligkeitenAbos = sqliteTable("faelligkeiten_abos", {
  personId: text("person_id").primaryKey(),
  thema: text("thema").notNull().unique(),
  push: integer("push", { mode: "boolean" }).notNull().default(true),
  abgewaehlt: text("abgewaehlt", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  gruppen: text("gruppen", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  gesendeteWoche: text("gesendete_woche"),
  erstelltAm: integer("erstellt_am", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

export type FaelligkeitenAbo = typeof faelligkeitenAbos.$inferSelect;

/**
 * WAS JEMAND IM LAUNCHER ANGEHEFTET HAT UND ZULETZT GEÖFFNET HAT (IDA-338), eine Zeile je Person.
 * Beide Listen tragen Schlüssel von `LauncherEintrag` (`portal`, `dienst:<id>` …) in der Reihenfolge
 * auf dem Schirm. Was jemand nicht mehr sehen darf, bleibt stehen und wird beim Lesen gegen die
 * sichtbaren Einträge gefiltert — ein Entzug wirkt so ohne Aufräumlauf, und eine Rückgabe des
 * Rechts stellt die alte Ordnung wieder her.
 *
 * KEINE Audit-Trigger: das ist eine Bedienvorliebe der Person selbst, kein fachlicher Datensatz,
 * und `zuletzt` ändert sich bei jedem Modulwechsel (`coverage-manifest.json` begründet dasselbe
 * für die beiden Aktionen).
 */
export const launcherVorlieben = sqliteTable("launcher_vorlieben", {
  personId: text("person_id").primaryKey(),
  angeheftet: text("angeheftet", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  zuletzt: text("zuletzt", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  aktualisiertAm: integer("aktualisiert_am", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  /**
   * Bis wohin die Person die Neuigkeiten gesehen hat (IDA-391): das jüngste Notizdatum beim letzten
   * Besuch und die Notizen genau dieses Tages. Die Schlüssel braucht es, weil eine Notiz nur ein Datum
   * trägt — eine zweite Notiz vom selben Tag, nach dem Besuch ausgerollt, wäre sonst nie „neu".
   * `null`: noch nie auf der Seite gewesen (siehe `neuigkeiten/auswahl.ts`, `vergleichsStand`).
   */
  neuigkeitenGesehen: text("neuigkeiten_gesehen", { mode: "json" }).$type<NeuigkeitenGesehen>(),
  /**
   * Bis wohin die Person die Neuigkeiten IM MODUL gelesen hat (Hinweis über dem Inhalt, `core/shell/
   * ModulNeuigkeiten.tsx`): je Registry-Key ein Stand wie `neuigkeitenGesehen`, nur über die Notizen
   * dieses Moduls. Getrennt von jenem, weil ein Modul nicht für alle anderen mitlesen darf: wer den
   * Hinweis im Lagerbuch schließt, hat die Notiz zur Gerätewartung noch nicht gesehen.
   */
  neuigkeitenModulGesehen: text("neuigkeiten_modul_gesehen", { mode: "json" }).$type<Record<string, NeuigkeitenGesehen>>(),
});

/** `bis` als `YYYY-MM-DD`, `schluessel` als `<modul>/<slug>`. */
export interface NeuigkeitenGesehen {
  bis: string;
  schluessel: string[];
}

export type LauncherVorlieben = typeof launcherVorlieben.$inferSelect;
