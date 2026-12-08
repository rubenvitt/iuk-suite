/**
 * WAHL LÖSCHEN — mit allem, was an ihr hängt, auch dem Ergebnis. Das Modul ist kein Protokollarchiv; das
 * Protokoll führt die Versammlungsleitung. Kein `"use client"` (Falle 6).
 *
 * Erlaubt nur im Entwurf und nach der Auszählung. Solange eine Wahl läuft oder geschlossen, aber nicht
 * ausgezählt ist, ließe sich sonst ein unliebsamer Ausgang vor dem Zählen verschwinden lassen.
 */
import { eq, sql } from "drizzle-orm";
import type { AbstimmenDb } from "../../_db/client";
import { wahlCodes, wahlen, wahlErgebnis, wahlKandidaten, wahlStimmzettel, wahlUrne } from "../../_db/schema";
import { effektiverStatus, type Status } from "./zustand";

export const LOESCHBAR: readonly Status[] = ["entwurf", "ausgezaehlt"];

export function istLoeschbar(status: Status): boolean {
  return LOESCHBAR.includes(status);
}

/**
 * Löscht die Wahl in EINER Transaktion; der Zustand wird darin frisch gelesen. Die Kinder zuerst und
 * ausdrücklich (nicht nur per Kaskade): so schreiben die anonymen Audit-Trigger von Codes, Urne und
 * Stimmzetteln noch den Anlagetag der Wahl statt des heutigen. Die Zeile „gelöscht“ zur Wahl selbst schreibt
 * `audit_wahlen_delete` in den Audit-Ausgang, der nicht an der Wahl hängt — sie überlebt.
 *
 * `secure_delete` überschreibt die freigewordenen Seiten mit Nullen; der Checkpoint danach schreibt sie in
 * die Datei und kürzt das WAL, damit der alte Inhalt dort nicht weiterlebt. Sicherungen von vorher bleiben,
 * wie sie sind.
 */
export function loescheWahl(db: AbstimmenDb, id: string, jetzt = Date.now()): boolean {
  db.all(sql`PRAGMA secure_delete = ON`);
  const geloescht = db.transaction((tx) => {
    const w = tx.select({ status: wahlen.status, frist: wahlen.frist }).from(wahlen).where(eq(wahlen.id, id)).get();
    if (!w || !istLoeschbar(effektiverStatus(w, jetzt))) return false;
    tx.delete(wahlUrne).where(eq(wahlUrne.wahlId, id)).run();
    tx.delete(wahlStimmzettel).where(eq(wahlStimmzettel.wahlId, id)).run();
    tx.delete(wahlCodes).where(eq(wahlCodes.wahlId, id)).run();
    tx.delete(wahlErgebnis).where(eq(wahlErgebnis.wahlId, id)).run();
    tx.delete(wahlKandidaten).where(eq(wahlKandidaten.wahlId, id)).run();
    return tx.delete(wahlen).where(eq(wahlen.id, id)).run().changes === 1;
  });
  if (geloescht) db.all(sql`PRAGMA wal_checkpoint(TRUNCATE)`);
  return geloescht;
}
