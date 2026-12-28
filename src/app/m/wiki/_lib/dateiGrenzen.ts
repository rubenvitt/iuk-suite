/**
 * DIE GRENZEN DER DATEIEN AN SEITEN — ohne `"use client"` und ohne Node-Importe, damit Formular, Route und
 * MCP-Werkzeug dieselben Zahlen lesen (Falle 6).
 */

/** Grenze je Datei. `src/proxy.ts` puffert höchstens 10 MB eines Anfragekörpers; darunter bleiben. */
export const DATEI_MAX_BYTES = 8 * 1024 * 1024;

/** Was angenommen wird — erkannt an den ersten Bytes, nie am Namen oder am mitgeschickten Typ. SVG nie (Skripte). */
export const ERLAUBTE_TYPEN = ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"] as const;
export type DateiMime = "image/png" | "image/jpeg" | "image/webp" | "application/pdf";
