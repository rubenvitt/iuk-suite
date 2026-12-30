/** Was die Hallentafel und ihr Service Worker (`swQuelle.ts`) gemeinsam kennen. Ohne `"use client"` (Falle 6). */

/** Steht nur in einer fertigen Tafel, nicht auf einer Fehlerseite. */
export const TAFEL_KENNUNG = 'data-rolle="hallentafel"';
/** Ohne Anmeldung erreichbar (`core/routing.ts`) und 503, wenn die Datenbank des Moduls fehlt. */
export const ERREICHBAR_PFAD = "/api/health/fahrzeuge";
/** Kopf der gespeicherten Tafel: wann sie vom Server kam, in Millisekunden der Uhr des Bildschirms. */
export const GESPEICHERT_KOPF = "x-gespeichert";
export const TAFEL_PFAD = "/hallentafel";
