/**
 * Welche Adressen Markdown im Wiki erzeugen darf — die eigentliche Sicherheitsgrenze des Renderers (der Rest
 * entsteht als React-Element bzw. maskiertes HTML, rohes HTML gibt es nicht).
 *
 * - Links: `http:`, `https:`, `mailto:` und relative Adressen (`/…`, `./…`, `../…`, `#…`, `pfad`). Alles andere
 *   (`javascript:`, `data:`, `vbscript:`, `file:` …) wird nicht verlinkt, der Linktext bleibt als Text stehen.
 *   Ebenso alles mit Leer- oder Steuerzeichen, mit `\` (Browser lesen ihn als `/`) und `//host` (protokollrelativ).
 * - Bilder: nur Dateien des Wikis (`/dateien/<uuid>`) und relative Bilddateien (`bild.png`, `./a/b.jpg`). Ein Bild
 *   von einem fremden Host lädt nichts nach (kein Tracking); statt des Bilds steht sein Alternativtext da.
 */
import { dateiIdAusPfad } from "../pfade";

const SCHEMA = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const ERLAUBTE_SCHEMATA = new Set(["http", "https", "mailto"]);

function unbedenklich(url: string): boolean {
  return url !== "" && !/[\u0000-\u0020\u007f-\u009f\u2028\u2029\\]/.test(url) && !url.startsWith("//");
}

/** Die Adresse, wenn sie ein erlaubter Link ist, sonst `null`. */
export function sichererLink(roh: string): string | null {
  const url = roh.trim();
  if (!unbedenklich(url)) return null;
  const schema = SCHEMA.exec(url);
  if (schema) return ERLAUBTE_SCHEMATA.has(schema[1].toLowerCase()) ? url : null;
  return url;
}

/** Die Adresse, wenn sie ein erlaubtes Bild ist, sonst `null`. */
export function sicheresBild(roh: string): string | null {
  const url = roh.trim();
  if (dateiIdAusPfad(url)) return url;
  if (!unbedenklich(url) || url.startsWith("/") || SCHEMA.test(url)) return null;
  return /^(\.{1,2}\/)*[A-Za-z0-9._~\-/%]+\.(png|jpe?g|gif|webp)$/i.test(url) ? url : null;
}

/** Ob ein Link die Seite verlässt (http/https) — er bekommt dann `rel="noopener noreferrer"` und ein neues Fenster. */
export function istExtern(url: string): boolean {
  return /^https?:/i.test(url);
}
