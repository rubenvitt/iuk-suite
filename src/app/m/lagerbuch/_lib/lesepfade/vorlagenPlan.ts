import { eq } from "drizzle-orm";
import { fachplaene, fahrzeugTemplates, lagerorte } from "../../_db/schema";
import type { Leser } from "./bestand";

/**
 * IDA-538 — DER FACHPLAN EINER VORLAGE. Der gespeicherte, sonst der gemeinsame Plan ihrer
 * Einheiten, wenn es genau einer ist (Vorlagen von vor Migration 0039). Ein eigener Plan einer
 * Einheit zählt nicht: er gehört ihr.
 */
export function planDerVorlage(db: Leser, templateId: string): string | null {
  const t = db.select({ p: fahrzeugTemplates.fachplanId }).from(fahrzeugTemplates).where(eq(fahrzeugTemplates.id, templateId)).get();
  if (!t) return null;
  if (t.p) return t.p;
  const gemeinsam = new Set(db.select({ id: fachplaene.id, e: fachplaene.einheitId }).from(fachplaene).all()
    .filter((p) => p.e === null).map((p) => p.id));
  const genutzt = new Set(db.select({ p: lagerorte.fachplanId }).from(lagerorte).where(eq(lagerorte.templateId, templateId)).all()
    .flatMap((l) => (l.p && gemeinsam.has(l.p) ? [l.p] : [])));
  return genutzt.size === 1 ? [...genutzt][0]! : null;
}
