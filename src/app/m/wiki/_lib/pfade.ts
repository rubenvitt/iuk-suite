/**
 * Die Pfade des Wikis auf seinem Host — eine Stelle für App, Suche, Markdown und API. Ohne Node-Importe und ohne
 * `"use client"` (Falle 6). Die Routen selbst baut die Oberfläche; wer hier etwas ändert, ändert sie mit.
 *
 * - `/b/<bereich>` und `/b/<bereich>/<seite>`: Bereich und Seite in der App (Slugs).
 * - `/dateien/<id>`: eine Datei (Bild, Anhang) mit Rechteprüfung. So steht sie im Markdown.
 * - `/o/<token>`, `/o/<token>/<seite>`, `/o/<token>/dateien/<id>`: die Leseansicht über den Freigabelink.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const bereichPfad = (bereichSlug: string) => `/b/${encodeURIComponent(bereichSlug)}`;
export const seitePfad = (bereichSlug: string, seitenSlug: string) => `${bereichPfad(bereichSlug)}/${encodeURIComponent(seitenSlug)}`;
export const dateiPfad = (dateiId: string) => `/dateien/${dateiId}`;
export const freigabePfad = (token: string) => `/o/${encodeURIComponent(token)}`;
export const freigabeSeitePfad = (token: string, seitenSlug: string) => `${freigabePfad(token)}/${encodeURIComponent(seitenSlug)}`;
export const freigabeDateiPfad = (token: string, dateiId: string) => `${freigabePfad(token)}/dateien/${dateiId}`;

/** Die Kennung aus einem Dateipfad im Markdown (`/dateien/<uuid>`), sonst `null`. */
export function dateiIdAusPfad(pfad: string): string | null {
  const m = /^\/dateien\/([0-9a-f-]{36})$/.exec(pfad);
  return m && UUID.test(m[1]) ? m[1] : null;
}

export const istUuid = (wert: unknown): wert is string => typeof wert === "string" && UUID.test(wert);
