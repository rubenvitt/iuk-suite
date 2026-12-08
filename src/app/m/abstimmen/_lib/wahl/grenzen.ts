/**
 * Mengengrenzen der Wahl, geteilt von Server Actions und Oberfläche (`OeffnenDialog`). Reine Werte: kein
 * `"use client"` (Falle 6) und keine Datenbank — so darf ein Client-Modul sie importieren.
 */
export const MAX_CODES_JE_SCHRITT = 500;
export const MAX_CODES_GESAMT = 2000;
