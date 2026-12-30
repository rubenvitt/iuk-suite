export { auditOutbox } from "@/core/audit/_db/schema";
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

/**
 * DIE WIDERRUFS-EPOCHE — eine Zeile je Person, und sie entsteht erst beim
 * ersten Widerruf. Keine Zeile heisst „nichts widerrufen", nicht „unbekannt".
 *
 * Die Tabelle liegt in `core` und nicht im Portal, weil die Frage suiteweit
 * ist: `core/auth` muss sie beantworten koennen, ohne in die Interna eines
 * Moduls zu greifen (dieselbe Begruendung wie bei `core/directory`).
 */
export const sitzungWiderruf = sqliteTable("sitzung_widerruf", {
  // Der OIDC-`sub` aus dem ID-Token; beim Dev-Login `dev:<email>`.
  sub: text("sub").primaryKey(),
  // Unix-SEKUNDEN, nicht Millisekunden: verglichen wird gegen
  // `token.angemeldetSeit`, und JWT-Zeitangaben sind Sekunden. Eine
  // Millisekunden-Zahl hier wuerde jede Sitzung widerrufen, ohne dass ein Typ
  // etwas merkt.
  widerrufenAb: integer("widerrufen_ab").notNull(),
  // Epoch MILLISEKUNDEN, wie `created_at`/`updated_at` in den Modulen. Rein
  // fuer die Nachschau — nie fuer den Vergleich.
  aktualisiertAm: integer("aktualisiert_am", { mode: "timestamp_ms" }).notNull(),
});

/**
 * TOTE REFRESH-TOKENS (IDA-516) — was Pocket ID mit `invalid_grant` abgelehnt hat. Das geloeschte Cookie erreicht
 * nur einen kooperierenden Browser; ein aufgehobenes truege die alten Gruppen sonst auf jedem Weg weiter, der nicht
 * selbst auffrischt. Je Token und nicht je Person: die uebrigen Geraete der Person leben weiter.
 */
export const totesRefreshToken = sqliteTable("totes_refresh_token", {
  // SHA-256 des Tokens, nie das Token selbst.
  hash: text("hash").primaryKey(),
  gestorbenAm: integer("gestorben_am", { mode: "timestamp_ms" }).notNull(),
});

/**
 * MCP-TOKENS NACH EINEM WIDERRUF (IDA-516) — nur fuer Personen MIT Epoche: jedes Zugriffs- und Refresh-Token, das
 * ueber `/token` des MCP-Hosts lief, mit dem Zeitpunkt der Anmeldung dahinter (`core/konto/mcpAnmeldung.ts`).
 */
export const mcpAnmeldung = sqliteTable("mcp_anmeldung", {
  hash: text("hash").primaryKey(),
  sub: text("sub").notNull(),
  // Unix-SEKUNDEN wie `widerrufenAb`.
  angemeldetSeit: integer("angemeldet_seit").notNull(),
  laeuftAb: integer("laeuft_ab", { mode: "timestamp_ms" }).notNull(),
});

export type SitzungWiderrufRow = typeof sitzungWiderruf.$inferSelect;
