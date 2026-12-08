/**
 * Zustände einer Wahl: Entwurf → Offen → Geschlossen → Ausgezählt. Kein `"use client"` (Falle 6).
 */
export const WAHL_STATUS = ["entwurf", "offen", "geschlossen", "ausgezaehlt"] as const;
export type Status = (typeof WAHL_STATUS)[number];

export const WAHL_REIHENFOLGE = ["alphabetisch", "eingabe"] as const;
export type Reihenfolge = (typeof WAHL_REIHENFOLGE)[number];

/**
 * Der Zustand, der gilt: Eine offene Wahl mit abgelaufener Frist ist geschlossen, auch wenn die Datenbank
 * noch `offen` trägt. Gespeichert wird das erst beim nächsten Schreibzugriff der Verwaltung — nie bei der
 * Abgabe, damit keine Zeile den Zeitpunkt einer Stimme trägt.
 */
export function effektiverStatus(wahl: { status: Status; frist: number | null }, jetzt: number): Status {
  if (wahl.status === "offen" && wahl.frist !== null && wahl.frist <= jetzt) return "geschlossen";
  return wahl.status;
}
