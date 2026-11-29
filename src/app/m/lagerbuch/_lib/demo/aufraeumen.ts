import type Database from "better-sqlite3";

/**
 * Entfernt aus einer ÜBUNGSKOPIE alle Einheiten (Fahrzeuge und Taschen) außer den genannten, samt
 * allem, was an ihnen hängt. Am Dienstabend soll niemand ein fremdes Fahrzeug als Ziel wählen können,
 * und die stillgelegten Originale stünden sonst mit gleichem Namen neben ihren Kopien.
 *
 * Die Verwaltung kann das nicht: `buchungen` ist append-only. Hier fallen die Löschsperren für die
 * Dauer der Transaktion und stehen danach wieder. Nie auf die Produktivdatenbank loslassen.
 */
export function entferneAndereEinheiten(sqlite: Database.Database, behalte: string[]): number {
  // Die Fremdschlüssel sind aus, damit die Einheiten zuerst gehen können; aufgeräumt wird unten von Hand.
  sqlite.pragma("foreign_keys = OFF");
  try {
    return sqlite.transaction(() => {
      const sperren = sqlite
        .prepare("select name, sql from sqlite_master where type = 'trigger' and name like '%\\_no\\_delete' escape '\\'")
        .all() as { name: string; sql: string }[];
      for (const s of sperren) sqlite.exec(`drop trigger "${s.name}"`);

      const weg = sqlite
        .prepare(`delete from lagerorte where typ = 'fahrzeug' and parent_id is null and id not in (${behalte.map(() => "?").join(",")})`)
        .run(...behalte).changes;
      // `ziel_id` ist kein Fremdschlüssel, die Prüfung unten sieht verwaiste Kärtchen also nicht.
      sqlite.prepare("delete from tokens where ziel_typ = 'fahrzeug' and ziel_id not in (select id from lagerorte)").run();
      // Kaskade von Hand: was auf etwas Gelöschtes zeigt, geht mit, bis nichts mehr verwaist ist.
      for (;;) {
        const waisen = sqlite.prepare("pragma foreign_key_check").all() as { table: string; rowid: number }[];
        if (waisen.length === 0) break;
        for (const w of waisen) sqlite.prepare(`delete from "${w.table}" where rowid = ?`).run(w.rowid);
      }

      for (const s of sperren) sqlite.exec(s.sql);
      sqlite.prepare("delete from audit_outbox").run();
      return weg;
    })();
  } finally {
    sqlite.pragma("foreign_keys = ON");
  }
}
