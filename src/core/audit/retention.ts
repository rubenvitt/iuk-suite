import { withAuditDatabase } from "./storage";
export function auditRetentionDays(): number {
  const raw = process.env.SUITE_AUDIT_AUFBEWAHRUNG_TAGE ?? "90";
  if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw)) || !Number.isSafeInteger(Number(raw) * 86400000)) throw new Error("SUITE_AUDIT_AUFBEWAHRUNG_TAGE muss eine positive ganze Zahl sein");
  return Number(raw);
}
export function auditCutoff(now = Date.now()): number { return now - auditRetentionDays() * 86400000; }
export function purgeAuditEvents(now = Date.now()): number {
  const cutoff = auditCutoff(now);
  return withAuditDatabase(db => db.prepare("DELETE FROM audit_events WHERE occurred_at < ?").run(cutoff).changes);
}

/** Rund 50 MB (gemessen: gut 500 Byte je Zeile samt Indizes). */
export const AUDIT_MAX_ANONYME_ABLEHNUNGEN = 100_000;
const ANONYME_ABLEHNUNG = "action = 'access_denied' AND json_extract(actor, '$.kind') = 'anonymous'";
/**
 * Mengengrenze neben der Aufbewahrung. Sie trifft NUR anonyme Ablehnungen, die ältesten zuerst: das ist die einzige
 * Zeilenart, die Fremde in Menge erzeugen können. Eine Grenze über alle Zeilen ließe sie echte Ereignisse verdrängen.
 */
export function kappeAnonymeAblehnungen(max = AUDIT_MAX_ANONYME_ABLEHNUNGEN): number {
  const entfernt = withAuditDatabase(db => {
    const zahl = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    if (zahl("SELECT count(*) n FROM audit_events") <= max) return 0;
    const zuviel = zahl(`SELECT count(*) n FROM audit_events WHERE ${ANONYME_ABLEHNUNG}`) - max;
    if (zuviel <= 0) return 0;
    return db.prepare(`DELETE FROM audit_events WHERE id IN (SELECT id FROM audit_events WHERE ${ANONYME_ABLEHNUNG} ORDER BY occurred_at, id LIMIT ?)`).run(zuviel).changes;
  });
  if (entfernt > 0) console.warn(`[audit] Mehr als ${max} anonyme Ablehnungen; die ältesten ${entfernt} wurden entfernt.`);
  return entfernt;
}
