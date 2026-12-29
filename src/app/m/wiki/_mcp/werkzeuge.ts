/**
 * DAS WIKI IM MCP-SERVER DER SUITE (WIKI-5). Lesen, suchen, Seiten anlegen, ändern und umhängen, Bilder und PDF
 * anhängen — mit den Rechten der angemeldeten Person, über dieselben Vorgänge wie App und HTTP-API
 * (`_lib/vorgaenge.ts`). Akteur je Aufruf aus `wikiAktionFuer` (Rechte können sich seit dem Auflisten geändert
 * haben). Nicht dabei: Bereiche, Zugriff, Freigabelinks und API-Schlüssel (Rechtevergabe gibt es im MCP nicht),
 * Löschen (geht in der App und über die API).
 *
 * Ohne Personenbezug: jede Ausgabe geht durch `_lib/dto.ts` — keine Namen von Bearbeitenden, keine Gruppen.
 *
 * Die Werkzeuge stehen als Liste `WIKI_WERKZEUGE` da, damit die Seite „Schnittstellen“ sie aus denselben
 * Definitionen zeigt, mit denen der Server sie anmeldet.
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { auditDenied } from "@/core/audit/server";
import { alsViewer, antwortFehler, antwortJson, mitRiegel, type McpModul } from "@/app/m/mcp/_lib/modul";
import { getDb } from "../_db/client";
import { DATEI_MAX_BYTES } from "../_lib/dateiGrenzen";
import { apiBereich, apiDatei, apiSeite, apiSeitenbaum, apiTreffer } from "../_lib/dto";
import { NOTIZ_MAX, TITEL_MAX } from "../_lib/eingabe";
import { auditAkteur, hatWikiZugang } from "../_lib/rechte";
import { alsErgebnis, type Akteur } from "../_lib/typen";
import {
  bereichLesen, bereicheLesen, dateiErsetzen, dateienDerSeite, dateiSpeichern, seiteAendern, seiteAnlegen, seiteLesen, seitenbaum, seiteVerschieben, suchen,
} from "../_lib/vorgaenge";
import { wikiAktionFuer } from "../_lib/zugang";

/** Grenze für `inhalt_base64`: die ganze JSON-Anfrage läuft durch den 10-MB-Puffer von `src/proxy.ts`. */
export const MCP_DATEI_MAX_BYTES = Math.min(7 * 1024 * 1024, DATEI_MAX_BYTES);
const MB = 1024 * 1024;

const LESEN = { readOnlyHint: true, openWorldHint: false } as const;
const SCHREIBEN = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

const seiteId = z.string().max(100).describe("Kennung der Seite (id aus wiki_seiten oder wiki_suchen)");
const bereich = z.string().max(100).describe("Kennung oder Slug des Bereichs (aus wiki_bereiche)");
const dateiName = z.string().min(1).max(200).describe("Dateiname, z. B. „funkkarte.png“");
const inhaltBase64 = z.string().max(Math.ceil(MCP_DATEI_MAX_BYTES / 3) * 4 + 4).describe("Die Datei als Base64");

/** Die Bytes aus Base64 (auch als `data:`-Adresse), oder der Satz, warum es nicht geht. */
function ausBase64(roh: string): Uint8Array | string {
  const text = roh.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(text)) return "inhalt_base64 ist kein gültiges Base64.";
  const bytes = new Uint8Array(Buffer.from(text, "base64"));
  return bytes.byteLength > MCP_DATEI_MAX_BYTES ? `Die Datei ist zu groß (höchstens ${MCP_DATEI_MAX_BYTES / MB} MB).` : bytes;
}

const markdown = z.string().max(200_000).describe("Inhalt in Markdown. Überschriften ab #, Kästen mit > [!hinweis] oder > [!achtung], Bilder als ![Text](/dateien/<id>)");

/** Ein Werkzeug: Name, Titel, ob es schreibt, Beschreibung, Eingabe und was es tut. */
interface Werkzeug<S extends z.ZodRawShape = z.ZodRawShape> {
  name: `wiki_${string}`;
  titel: string;
  schreibt: boolean;
  beschreibung: string;
  eingabe: S;
  ausfuehren: (akteur: Akteur, args: z.infer<z.ZodObject<S>>) => unknown;
}

const werkzeug = <S extends z.ZodRawShape>(w: Werkzeug<S>) => w as unknown as Werkzeug;

export const WIKI_WERKZEUGE: readonly Werkzeug[] = [
  werkzeug({
    name: "wiki_bereiche", titel: "Bereiche auflisten", schreibt: false,
    beschreibung: "Die Bereiche des Wikis, die du lesen darfst. schreibbar sagt, ob du dort Seiten anlegen und ändern darfst.",
    eingabe: {},
    ausfuehren: (a) => bereicheLesen(getDb(), a).map(apiBereich),
  }),
  werkzeug({
    name: "wiki_seiten", titel: "Seiten eines Bereichs", schreibt: false,
    beschreibung: "Der Seitenbaum eines Bereichs (ohne Inhalt): id, Titel, Slug, eltern_id und Unterseiten unter kinder.",
    eingabe: { bereich },
    ausfuehren: (a, { bereich: b }) => {
      const db = getDb();
      const dto = bereichLesen(db, a, b);
      return { bereich: apiBereich(dto), seiten: apiSeitenbaum(seitenbaum(db, a, dto.id)) };
    },
  }),
  werkzeug({
    name: "wiki_seite", titel: "Seite lesen", schreibt: false,
    beschreibung: "Eine Seite mit Inhalt als Markdown, ihrer revision (für wiki_seite_aendern), dem Pfad darüber und den angehängten Dateien.",
    eingabe: { seite_id: seiteId },
    ausfuehren: (a, { seite_id }) => {
      const db = getDb();
      const { seite, pfad } = seiteLesen(db, a, seite_id);
      return { ...apiSeite(seite), pfad: pfad.map((p) => ({ id: p.id, titel: p.titel })), dateien: dateienDerSeite(db, a, seite.id).map(apiDatei) };
    },
  }),
  werkzeug({
    name: "wiki_suchen", titel: "Im Wiki suchen", schreibt: false,
    beschreibung: "Volltextsuche über Titel und Inhalt aller Bereiche, die du lesen darfst (oder nur eines).",
    eingabe: {
      begriff: z.string().min(1).max(200).describe("Suchbegriff"),
      bereich: bereich.optional().describe("Nur in diesem Bereich (Kennung oder Slug)"),
      grenze: z.number().int().min(1).max(50).optional().describe("Höchstens so viele Treffer, Vorgabe 20"),
    },
    ausfuehren: (a, { begriff, bereich: b, grenze }) => {
      const db = getDb();
      return suchen(db, a, begriff, { bereichId: b ? bereichLesen(db, a, b).id : undefined, grenze }).map(apiTreffer);
    },
  }),
  werkzeug({
    name: "wiki_seite_anlegen", titel: "Seite anlegen", schreibt: true,
    beschreibung: "Legt eine Seite in einem Bereich an, in dem du schreiben darfst; mit eltern_id als Unterseite.",
    eingabe: {
      bereich,
      titel: z.string().min(1).max(TITEL_MAX),
      markdown: markdown.optional(),
      eltern_id: z.string().max(100).optional().describe("Elternseite im selben Bereich; ohne Angabe oberste Ebene"),
      notiz: z.string().max(NOTIZ_MAX).optional().describe("Änderungsnotiz für den Verlauf"),
    },
    ausfuehren: (a, { bereich: b, titel, markdown: inhalt, eltern_id, notiz }) => {
      const db = getDb();
      return apiSeite(seiteAnlegen(db, a, { bereichId: bereichLesen(db, a, b).id, elternId: eltern_id ?? null, titel, inhalt, notiz }));
    },
  }),
  werkzeug({
    name: "wiki_seite_aendern", titel: "Seite ändern", schreibt: true,
    beschreibung: "Ändert Titel und/oder Inhalt einer Seite. revision ist die aus wiki_seite; hat jemand die Seite inzwischen geändert, wird abgelehnt und die aktuelle Revision genannt — dann neu lesen und die Änderung darauf anwenden. markdown ersetzt den ganzen Inhalt.",
    eingabe: {
      seite_id: seiteId,
      revision: z.number().int().min(1).describe("revision aus wiki_seite"),
      titel: z.string().min(1).max(TITEL_MAX).optional(),
      markdown: markdown.optional(),
      notiz: z.string().max(NOTIZ_MAX).optional().describe("Änderungsnotiz für den Verlauf"),
    },
    ausfuehren: (a, { seite_id, revision, titel, markdown: inhalt, notiz }) => apiSeite(seiteAendern(getDb(), a, seite_id, { revision, titel, inhalt, notiz })),
  }),
  werkzeug({
    name: "wiki_seite_verschieben", titel: "Seite verschieben", schreibt: true,
    beschreibung: "Hängt eine Seite mit allen Unterseiten um: unter eine andere Seite (eltern_id), auf die oberste Ebene (eltern_id null), an eine Stelle unter den Geschwistern (position ab 0) oder in einen anderen Bereich (Schreibrecht in beiden). Keine neue Fassung.",
    eingabe: {
      seite_id: seiteId,
      eltern_id: z.string().max(100).nullable().describe("Neue Elternseite; null = oberste Ebene"),
      bereich: bereich.optional().describe("Anderer Bereich; ohne Angabe bleibt er"),
      position: z.number().int().min(0).optional().describe("Stelle unter den Geschwistern; ohne Angabe ans Ende"),
    },
    ausfuehren: (a, { seite_id, eltern_id, bereich: b, position }) => {
      const db = getDb();
      return apiSeite(seiteVerschieben(db, a, seite_id, { elternId: eltern_id, bereichId: b ? bereichLesen(db, a, b).id : undefined, position }));
    },
  }),
  werkzeug({
    name: "wiki_datei_hochladen", titel: "Bild oder PDF anhängen", schreibt: true,
    beschreibung: `Hängt ein Bild (PNG, JPEG, WebP, GIF) oder ein PDF an eine Seite, als Base64 bis ${MCP_DATEI_MAX_BYTES / MB} MB. Der Inhalt der Seite bleibt; markdown in der Antwort ist der Schnipsel zum Einbinden mit wiki_seite_aendern.`,
    eingabe: {
      seite_id: seiteId,
      name: dateiName,
      inhalt_base64: inhaltBase64,
    },
    ausfuehren: async (a, { seite_id, name, inhalt_base64 }) => {
      const bytes = ausBase64(inhalt_base64);
      return typeof bytes === "string" ? antwortFehler(bytes) : apiDatei(await dateiSpeichern(getDb(), a, seite_id, { name, bytes }));
    },
  }),
  werkzeug({
    name: "wiki_datei_ersetzen", titel: "Datei durch neue Version ersetzen", schreibt: true,
    beschreibung: `Ersetzt eine angehängte Datei durch eine neue Version, als Base64 bis ${MCP_DATEI_MAX_BYTES / MB} MB. Kennung und Adresse bleiben gleich, auch über den Freigabelink. PDF nur durch PDF, Bild nur durch Bild. Die alte Version ist danach weg.`,
    eingabe: {
      datei_id: z.string().describe("Kennung der Datei aus wiki_seite"),
      name: dateiName,
      inhalt_base64: inhaltBase64,
    },
    ausfuehren: async (a, { datei_id, name, inhalt_base64 }) => {
      const bytes = ausBase64(inhalt_base64);
      return typeof bytes === "string" ? antwortFehler(bytes) : apiDatei(await dateiErsetzen(getDb(), a, datei_id, { name, bytes }));
    },
  }),
];

function istAntwort(wert: unknown): wert is CallToolResult {
  return !!wert && typeof wert === "object" && "content" in wert && Array.isArray((wert as CallToolResult).content);
}

export const wikiMcp: McpModul = {
  key: "wiki",
  registriere(server: McpServer, person) {
    const viewer = alsViewer(person);
    if (!hatWikiZugang(viewer.groups)) return;
    for (const w of WIKI_WERKZEUGE) {
      server.registerTool(w.name, {
        title: w.titel, description: w.beschreibung, inputSchema: w.eingabe, annotations: w.schreibt ? SCHREIBEN : LESEN,
      }, (args: Record<string, unknown>) => mitRiegel(async () => {
        const akteur = wikiAktionFuer(viewer);
        const r = await alsErgebnis(() => w.ausfuehren(akteur, args as never));
        if (r.ok) return istAntwort(r.wert) ? r.wert : antwortJson(r.wert);
        if (r.code === "verboten") auditDenied("wiki", auditAkteur(akteur));
        if (r.revision !== undefined) return antwortFehler(`${r.fehler} Aktuelle revision: ${r.revision}.`);
        return antwortFehler(r.fehler, r.felder);
      }));
    }
  },
};
