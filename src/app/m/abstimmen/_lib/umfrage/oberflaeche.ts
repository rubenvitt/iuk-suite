/**
 * Reine Bausteine der Umfrage-Verwaltung, geteilt von Server-Seiten und Client-Inseln. Kein `"use client"`
 * (Falle 6).
 */
import type { Statuston } from "@/core/status/Statuschip";
import type { UmfrageStatus } from "./zustand";

export const UMFRAGE_STATUS_TITEL: Record<UmfrageStatus, string> = {
  entwurf: "Entwurf",
  offen: "Offen",
  geschlossen: "Geschlossen",
};

/** Nie `fehler` (Falle 3): ein Zustand ist keine Störung. */
export const UMFRAGE_STATUS_TON: Record<UmfrageStatus, Statuston> = {
  entwurf: "neutral",
  offen: "info",
  geschlossen: "ok",
};

/** „1 Antwort“ / „3 Antworten“. */
export function antwortenText(n: number): string {
  return n === 1 ? "1 Antwort" : `${n} Antworten`;
}

/** Beschriftung des Zugangs zur Auswertung: „Auswertung (3 Antworten)“, ohne Antworten nur „Auswertung“. */
export function auswertungText(n: number): string {
  return n === 0 ? "Auswertung" : `Auswertung (${antwortenText(n)})`;
}

/**
 * Die Ablehnung von `umfrageSpeichern`, wenn eine Strukturänderung auf schon vorhandene Antworten trifft. Hier
 * statt in der Action (eine `"use server"`-Datei exportiert nur Funktionen): der Baukasten erkennt an genau
 * diesem Text, dass er „Strukturänderungen verwerfen“ anbieten muss.
 */
export const STRUKTUR_GESPERRT = "Diese Umfrage hat schon Antworten. Ändern kannst du nur noch Texte — für mehr dupliziere sie.";

/** Der Titel einer frisch angelegten Umfrage; der Baukasten setzt den Fokus in dieses Feld. */
export const NEUE_UMFRAGE_TITEL = "Neue Umfrage";
