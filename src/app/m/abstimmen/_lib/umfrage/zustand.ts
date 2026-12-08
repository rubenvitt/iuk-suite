/**
 * Zustände einer Umfrage: Entwurf → Offen → Geschlossen. Kein `"use client"` (Falle 6).
 */
export const UMFRAGE_STATUS = ["entwurf", "offen", "geschlossen"] as const;
export type UmfrageStatus = (typeof UMFRAGE_STATUS)[number];

/**
 * Der Zustand, der gilt: Eine offene Umfrage mit abgelaufener Frist ist geschlossen, auch wenn die
 * Datenbank noch `offen` trägt (wie bei der Wahl, `wahl/zustand.ts`). Die Abgabe schreibt das nie fest.
 */
export function effektiverUmfrageStatus(u: { status: UmfrageStatus; frist: number | null }, jetzt: number): UmfrageStatus {
  if (u.status === "offen" && u.frist !== null && u.frist <= jetzt) return "geschlossen";
  return u.status;
}
