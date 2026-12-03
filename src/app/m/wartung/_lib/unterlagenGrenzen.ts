/**
 * DIE ZAHLEN DER UNTERLAGEN (IDA-300, IDA-438) — ohne `"use client"` und ohne Node-Importe: die Karte in der Akte
 * (Client) liest sie ebenso wie die Routen und das MCP-Werkzeug (Falle 6).
 */

/** Grenze je Datei. Ein Handbuch mit vielen Fotos hat leicht 100 MB und mehr (Ruben, 2026-12-03: 200 MB). */
export const UNTERLAGE_MAX_BYTES = 200 * 1024 * 1024;

/**
 * Größe eines Stücks beim Hochladen aus der App. `src/proxy.ts` puffert höchstens 10 MB eines Anfragekörpers
 * (`proxyClientMaxBodySize`, Next.js 16) und schneidet darüber still ab; Cloudflare nimmt im Free-Plan höchstens
 * 100 MB je Anfrage. In Stücken ist beides aus dem Spiel — wie `FILES_CHUNK_BYTES` im Modul Dateien.
 */
export const UNTERLAGE_STUECK_BYTES = 4 * 1024 * 1024;

/**
 * Grenze für `inhalt_base64` am MCP-Werkzeug: die ganze JSON-Anfrage läuft durch denselben 10-MB-Puffer, Base64
 * macht aus 7 MB rund 9,4 MB. Größere Dateien holt das Werkzeug über `adresse`, das geht bis `UNTERLAGE_MAX_BYTES`.
 */
export const UNTERLAGE_BASE64_MAX_BYTES = 7 * 1024 * 1024;

export const MB = 1024 * 1024;
