/**
 * Grenzen des technischen Checks (IDA-490), für Telefon und Server gleich. Ohne Node-Importe, damit das
 * Formular sie lesen kann; kein `"use client"` (Falle 6).
 */

/** Höchstens so viele Fotos je Mangel bzw. Ergänzung. */
export const MAX_FOTOS_JE_MANGEL = 3;
/** Höchstens so viele Fotos je Sendung, über alle Mängel zusammen: jedes kostet einen Virenscan (IDA-508). */
export const MAX_FOTOS_JE_SENDUNG = 24;
/** Höchstens so viele Mängel je Sendung (Punkte und freie Einträge zusammen). */
export const MAX_MAENGEL = 40;
/** Längen der Textfelder. */
export const NAME_MAX = 120;
export const BESCHREIBUNG_MAX = 2000;
export const STELLE_MAX = 200;
export const BEGRUENDUNG_MAX = 300;
export const BEMERKUNG_MAX = 2000;
