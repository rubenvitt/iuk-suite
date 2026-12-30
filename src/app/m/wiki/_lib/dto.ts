/**
 * ABBILDER FÜR HTTP-API UND MCP — ohne Personenbezug (Vorgabe: keine Namen von Bearbeitenden, keine Gruppen).
 * Wer an API oder MCP etwas ausgibt, schickt es durch diese Funktionen, nie ein DTO aus `typen.ts` direkt: dort
 * stehen `geaendertVonName` und `vonName`. Ohne Node-Importe.
 */
import { markdownAlsHtml } from "./markdown/html";
import type { BereichDTO, DateiDTO, RevisionDTO, SeiteDTO, SeiteKurzDTO, SeitenKnoten, SuchTrefferDTO } from "./typen";

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

export interface ApiBereich { id: string; name: string; slug: string; schreibbar: boolean }
export interface ApiSeiteKurz { id: string; bereich_id: string; eltern_id: string | null; titel: string; slug: string; sortierung: number; geaendert_am: string }
export interface ApiSeitenKnoten extends ApiSeiteKurz { kinder: ApiSeitenKnoten[] }
export interface ApiSeite extends ApiSeiteKurz { revision: number; angelegt_am: string; markdown: string; html?: string }
export interface ApiRevision { nr: number; titel: string; notiz: string; am: string }
export interface ApiTreffer { seite_id: string; bereich_id: string; bereich: string; titel: string; slug: string; auszug: string }
export interface ApiDatei { id: string; seite_id: string; name: string; mime: string; art: "bild" | "anhang"; groesse: number; pfad: string; markdown: string }

export function apiBereich(b: BereichDTO): ApiBereich {
  return { id: b.id, name: b.name, slug: b.slug, schreibbar: b.darfSchreiben };
}

export function apiSeiteKurz(s: SeiteKurzDTO): ApiSeiteKurz {
  return { id: s.id, bereich_id: s.bereichId, eltern_id: s.elternId, titel: s.titel, slug: s.slug, sortierung: s.sortierung, geaendert_am: iso(s.geaendertAm)! };
}

export function apiSeitenbaum(knoten: readonly SeitenKnoten[]): ApiSeitenKnoten[] {
  return knoten.map((k) => ({ ...apiSeiteKurz(k), kinder: apiSeitenbaum(k.kinder) }));
}

/** Die Seite als Markdown; mit `html: true` zusätzlich gerendert (dieselbe sichere Darstellung wie die App). */
export function apiSeite(s: SeiteDTO, optionen: { html?: boolean; seitenLink?: (ziel: string) => string | null } = {}): ApiSeite {
  return {
    ...apiSeiteKurz(s), revision: s.revision, angelegt_am: iso(s.angelegtAm)!, markdown: s.inhalt,
    ...(optionen.html ? { html: markdownAlsHtml(s.inhalt, { seitenLink: optionen.seitenLink }) } : {}),
  };
}

export function apiRevision(r: RevisionDTO): ApiRevision {
  return { nr: r.nr, titel: r.titel, notiz: r.notiz, am: iso(r.am)! };
}

export function apiTreffer(t: SuchTrefferDTO): ApiTreffer {
  return { seite_id: t.seiteId, bereich_id: t.bereichId, bereich: t.bereichName, titel: t.titel, slug: t.slug, auszug: t.auszug.map((a) => a.text).join("").trim() };
}

export function apiDatei(d: DateiDTO): ApiDatei {
  return {
    id: d.id, seite_id: d.seiteId, name: d.name, mime: d.mime, art: d.art, groesse: d.groesse, pfad: d.pfad,
    markdown: d.art === "bild" ? `![${d.name.replace(/[[\]]/g, "")}](${d.pfad})` : `[${d.name.replace(/[[\]]/g, "")}](${d.pfad})`,
  };
}
