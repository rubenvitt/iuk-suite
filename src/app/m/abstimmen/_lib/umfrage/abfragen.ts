/**
 * Lesende Abfragen der Umfrage. Server-only, kein `"use client"` (Falle 6). Objekt-Zugehörigkeit prüfen
 * die Aufrufer (`darfVerwalten`) — diese Funktionen nehmen die Kennung, wie sie kommt.
 */
import { asc, count, desc, eq } from "drizzle-orm";
import type { AbstimmenDb } from "../../_db/client";
import { umfrageAntworten, umfragen } from "../../_db/schema";
import type { Akteur } from "../zugang";
import type { Antwortwert } from "./antworten";
import type { Frage } from "./fragen";
import { effektiverUmfrageStatus, type UmfrageStatus } from "./zustand";

export const UMFRAGE_GEHEIMNIS_ZEICHEN = 24;

export type UmfrageDaten = {
  id: string;
  besitzerSub: string;
  titel: string;
  einleitung: string;
  abschluss: string;
  fragen: Frage[];
  geheimnis: string;
  /** Der geltende Zustand (`effektiverUmfrageStatus`). */
  status: UmfrageStatus;
  /** Der gespeicherte Zustand; weicht nur bei abgelaufener Frist ab. */
  gespeicherterStatus: UmfrageStatus;
  frist: number | null;
  erstellt: number;
};

/** Was die öffentliche Abgabeseite braucht — ohne Besitz und Geheimnis. */
export type UmfrageOeffentlich = Pick<UmfrageDaten, "id" | "titel" | "einleitung" | "abschluss" | "fragen" | "status" | "frist">;

export type UmfrageUebersicht = {
  id: string;
  titel: string;
  status: UmfrageStatus;
  frist: number | null;
  erstellt: number;
  besitzerSub: string;
  antworten: number;
};

export function ladeUmfrage(db: AbstimmenDb, id: string, jetzt = Date.now()): UmfrageDaten | null {
  const u = db.select().from(umfragen).where(eq(umfragen.id, id)).get();
  if (!u) return null;
  return {
    ...u,
    fragen: JSON.parse(u.fragen) as Frage[],
    status: effektiverUmfrageStatus(u, jetzt),
    gespeicherterStatus: u.status,
  };
}

/** Die Umfrage hinter dem öffentlichen Link; `null` bei falscher Form oder unbekanntem Geheimnis. */
export function umfragePerGeheimnis(db: AbstimmenDb, geheimnis: string, jetzt = Date.now()): UmfrageOeffentlich | null {
  if (typeof geheimnis !== "string" || geheimnis.length !== UMFRAGE_GEHEIMNIS_ZEICHEN) return null;
  const zeile = db.select({ id: umfragen.id }).from(umfragen).where(eq(umfragen.geheimnis, geheimnis)).get();
  const u = zeile ? ladeUmfrage(db, zeile.id, jetzt) : null;
  if (!u) return null;
  return { id: u.id, titel: u.titel, einleitung: u.einleitung, abschluss: u.abschluss, fragen: u.fragen, status: u.status, frist: u.frist };
}

/** Eigene Umfragen mit Antwortzahl; Modul-Admins sehen alle. Neueste zuerst. */
export function umfragenFuer(db: AbstimmenDb, akteur: Akteur, jetzt = Date.now()): UmfrageUebersicht[] {
  const zeilen = db
    .select({
      id: umfragen.id,
      titel: umfragen.titel,
      status: umfragen.status,
      frist: umfragen.frist,
      erstellt: umfragen.erstellt,
      besitzerSub: umfragen.besitzerSub,
      antworten: count(umfrageAntworten.id),
    })
    .from(umfragen)
    .leftJoin(umfrageAntworten, eq(umfrageAntworten.umfrageId, umfragen.id))
    .where(akteur.istAdmin ? undefined : eq(umfragen.besitzerSub, akteur.sub))
    .groupBy(umfragen.id)
    .orderBy(desc(umfragen.erstellt))
    .all();
  return zeilen.map((z) => ({ ...z, status: effektiverUmfrageStatus(z, jetzt) }));
}

/** Alle Antworten in Schlüsselreihenfolge (zufällig, nicht Eingangsreihenfolge). */
export function antwortenVon(db: AbstimmenDb, id: string): Record<string, Antwortwert>[] {
  return db
    .select({ antworten: umfrageAntworten.antworten })
    .from(umfrageAntworten)
    .where(eq(umfrageAntworten.umfrageId, id))
    .orderBy(asc(umfrageAntworten.id))
    .all()
    .map((z) => JSON.parse(z.antworten) as Record<string, Antwortwert>);
}

export function antwortZahl(db: AbstimmenDb, id: string): number {
  return db.select({ n: count() }).from(umfrageAntworten).where(eq(umfrageAntworten.umfrageId, id)).get()?.n ?? 0;
}
