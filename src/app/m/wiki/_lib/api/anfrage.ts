/**
 * DIE HTTP-API DES WIKIS (`/api/v1/…`), ohne Next: Route (`api/v1/[...pfad]/route.ts`) und Tests rufen dieselbe
 * Funktion. Reihenfolge: Notbremse → Schlüssel (401) → Endpunkt (404/405) → Vorgang mit dem Akteur des Schlüssels →
 * Abbild ohne Personenbezug (`dto.ts`).
 *
 * Rechte prüft allein die Vorgangsschicht: Recht und Bereiche des Schlüssels kommen aus der Datenbank. Was der
 * Schlüssel nicht lesen darf, ist 404 (verrät keine Existenz); lesen ja, schreiben nein ist 403 und eine
 * Audit-Zeile (`abgelehnt`). Fehler sind immer JSON: `{ "error": { "code", "message", … } }`.
 */
import { RateLimiter } from "@/core/ratelimit";
import type { WikiDb } from "../../_db/client";
import { DATEI_MAX_BYTES } from "../dateiGrenzen";
import { apiBereich, apiDatei, apiSeite, apiSeitenbaum, apiTreffer } from "../dto";
import { bearerAus, schluesselPruefen } from "../schluessel";
import { httpStatus, RevisionsKonflikt, WikiFehler, type Akteur, type SeiteDTO } from "../typen";
import {
  bereicheLesen, bereichLesen, dateiErsetzen, dateiLesen, dateienDerSeite, dateiSpeichern, seiteAendern, seiteAnlegen, seiteLesen, seiteLoeschen, seitenbaum, suchen,
  verweisLink,
} from "../vorgaenge";
import { API_BASIS, finde, type EndpunktName } from "./endpunkte";

/** Größter JSON-Körper. Der Inhalt einer Seite darf 200 000 Zeichen haben (`INHALT_MAX`), in UTF-8 bis 800 KB. */
export const JSON_MAX_BYTES = 1024 * 1024;
/** Multipart-Hülle um eine Datei (Grenzen, Kopfzeilen, Name). */
const HUELLE_BYTES = 64 * 1024;

export const API_SCHRANKE = { fensterMs: 60_000, fehlMax: 30, anfragenMax: 600 } as const;
export interface ApiSchranken { fehlversuche: RateLimiter; anfragen: RateLimiter }
export function neueApiSchranken(now?: () => number): ApiSchranken {
  return {
    fehlversuche: new RateLimiter({ windowMs: API_SCHRANKE.fensterMs, max: API_SCHRANKE.fehlMax, now }),
    anfragen: new RateLimiter({ windowMs: API_SCHRANKE.fensterMs, max: API_SCHRANKE.anfragenMax, now }),
  };
}

export interface ApiUmgebung {
  db: WikiDb;
  schranken: ApiSchranken;
  /** Absender (Notbremse für falsche Schlüssel), `clientIpAus`. */
  absender: string;
  jetzt?: number;
  /** Eine Ablehnung (403) für das Audit-Log; die Route reicht `auditDenied` hinein. */
  abgelehnt?: (akteur: Akteur) => void;
}

const KOPF = { "Cache-Control": "no-store" } as const;

function json(wert: unknown, status = 200, mehr: Record<string, string> = {}): Response {
  return Response.json(wert, { status, headers: { ...KOPF, ...mehr } });
}

export function apiFehler(status: number, code: string, message: string, mehr: Record<string, unknown> = {}, kopf: Record<string, string> = {}): Response {
  return json({ error: { code, message, ...mehr } }, status, kopf);
}

const etag = (s: SeiteDTO) => ({ ETag: `"${s.revision}"` });

/** Die Feldnamen der Vorgänge so, wie die API sie nennt. */
const FELD: Record<string, string> = { inhalt: "markdown", elternId: "eltern_id", bereichId: "bereich", revision: "revision" };
function felderAlsApi(felder: Record<string, string> | undefined): Record<string, string> | undefined {
  return felder && Object.fromEntries(Object.entries(felder).map(([k, v]) => [FELD[k] ?? k, v]));
}

/** `If-Match: "3"`, `W/"3"` oder `3` → 3; fehlt → `undefined`; unlesbar → `null`. */
export function revisionAusIfMatch(kopf: string | null): number | null | undefined {
  if (kopf === null || kopf.trim() === "") return undefined;
  const m = /^(?:W\/)?"?(\d{1,9})"?$/.exec(kopf.trim());
  return m ? Number(m[1]) : null;
}

class Abbruch extends Error {
  constructor(readonly antwort: Response) { super("abbruch"); }
}

async function jsonKoerper(req: Request): Promise<Record<string, unknown>> {
  if (!/^application\/json\b/i.test(req.headers.get("content-type") ?? "")) {
    throw new Abbruch(apiFehler(415, "dateityp", "Bitte als application/json senden."));
  }
  if (Number(req.headers.get("content-length") ?? 0) > JSON_MAX_BYTES) throw new Abbruch(apiFehler(413, "zu_gross", "Die Anfrage ist zu groß."));
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > JSON_MAX_BYTES) throw new Abbruch(apiFehler(413, "zu_gross", "Die Anfrage ist zu groß."));
  let wert: unknown;
  try {
    wert = JSON.parse(text);
  } catch {
    throw new Abbruch(apiFehler(400, "json", "Der Körper ist kein gültiges JSON."));
  }
  if (!wert || typeof wert !== "object" || Array.isArray(wert)) throw new Abbruch(apiFehler(400, "json", "Erwartet wird ein JSON-Objekt."));
  return wert as Record<string, unknown>;
}

/** Das Feld `datei` aus `multipart/form-data`; `darf` läuft vor dem Einlesen und wirft, wenn der Schlüssel nicht darf. */
async function dateiAusKoerper(req: Request, darf: () => unknown): Promise<{ name: string; bytes: Uint8Array }> {
  if (!/^multipart\/form-data\b/i.test(req.headers.get("content-type") ?? "")) {
    throw new Abbruch(apiFehler(415, "dateityp", "Bitte als multipart/form-data mit dem Feld datei senden."));
  }
  if (Number(req.headers.get("content-length") ?? 0) > DATEI_MAX_BYTES + HUELLE_BYTES) throw new Abbruch(apiFehler(413, "zu_gross", "Die Datei ist zu groß."));
  darf();
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new Abbruch(apiFehler(400, "multipart", "Der Körper ist kein gültiges multipart/form-data."));
  }
  const datei = form.get("datei");
  if (!(datei instanceof File)) throw new WikiFehler("ungueltig", "Bitte die Datei im Feld datei senden.", { datei: "Pflichtfeld" });
  if (datei.size > DATEI_MAX_BYTES) throw new Abbruch(apiFehler(413, "zu_gross", "Die Datei ist zu groß."));
  return { name: datei.name || "datei", bytes: new Uint8Array(await datei.arrayBuffer()) };
}

const text = (v: unknown) => (v === undefined || v === null ? undefined : v);

type Bearbeiter = (a: { req: Request; url: URL; akteur: Akteur; werte: Record<string, string>; u: ApiUmgebung }) => Promise<Response> | Response;

const BEARBEITER: Record<EndpunktName, Bearbeiter> = {
  bereiche: ({ akteur, u }) => json({ bereiche: bereicheLesen(u.db, akteur, u.jetzt).map(apiBereich) }),

  seiten_des_bereichs: ({ akteur, werte, u }) => {
    const b = bereichLesen(u.db, akteur, werte.bereich, u.jetzt);
    return json({ bereich: apiBereich(b), seiten: apiSeitenbaum(seitenbaum(u.db, akteur, b.id)) });
  },

  seite: ({ url, akteur, werte, u }) => {
    const format = url.searchParams.get("format");
    if (format !== null && format !== "markdown" && format !== "html") throw new WikiFehler("ungueltig", "format ist markdown oder html.", { format: "markdown oder html" });
    const { seite, pfad } = seiteLesen(u.db, akteur, werte.id, { jetzt: u.jetzt });
    return json({
      ...apiSeite(seite, format === "html" ? { html: true, seitenLink: verweisLink(u.db, akteur, seite) } : {}),
      pfad: pfad.map((p) => ({ id: p.id, titel: p.titel, slug: p.slug })),
      dateien: dateienDerSeite(u.db, akteur, seite.id).map(apiDatei),
    }, 200, etag(seite));
  },

  suche: ({ url, akteur, u }) => {
    const q = url.searchParams.get("q")?.trim() ?? "";
    if (!q) throw new WikiFehler("ungueltig", "Bitte einen Suchbegriff angeben.", { q: "Pflichtfeld" });
    const bereich = url.searchParams.get("bereich");
    const bereichId = bereich ? bereichLesen(u.db, akteur, bereich, u.jetzt).id : undefined;
    const grenze = Number(url.searchParams.get("grenze") ?? 20);
    return json({ treffer: suchen(u.db, akteur, q, { bereichId, grenze: Number.isFinite(grenze) ? grenze : 20 }).map(apiTreffer) });
  },

  seite_anlegen: async ({ req, akteur, werte, u }) => {
    const b = bereichLesen(u.db, akteur, werte.bereich, u.jetzt);
    const k = await jsonKoerper(req);
    const s = seiteAnlegen(u.db, akteur, {
      bereichId: b.id, elternId: text(k.eltern_id) ?? null, titel: k.titel, inhalt: text(k.markdown), notiz: text(k.notiz),
    });
    return json(apiSeite(s), 201, { ...etag(s), Location: `${API_BASIS}/seiten/${s.id}` });
  },

  seite_aendern: async ({ req, akteur, werte, u }) => {
    const k = await jsonKoerper(req);
    const ausKopf = revisionAusIfMatch(req.headers.get("if-match"));
    if (ausKopf === null) throw new WikiFehler("ungueltig", "If-Match ist keine Revision.", { revision: "If-Match: \"<revision>\"" });
    const ausKoerper = k.revision;
    if (ausKopf !== undefined && ausKoerper !== undefined && ausKoerper !== ausKopf) {
      throw new WikiFehler("ungueltig", "If-Match und revision widersprechen sich.", { revision: "widersprüchlich" });
    }
    const revision = ausKopf ?? ausKoerper;
    if (revision === undefined) {
      return apiFehler(428, "revision_fehlt", "Bitte die gelesene Revision mitschicken (If-Match oder revision).");
    }
    const s = seiteAendern(u.db, akteur, werte.id, { revision, titel: text(k.titel), inhalt: text(k.markdown), notiz: text(k.notiz) });
    return json(apiSeite(s), 200, etag(s));
  },

  seite_loeschen: ({ akteur, werte, u }) => json({ papierkorb: seiteLoeschen(u.db, akteur, werte.id) }),

  // Erst das Recht, dann den Körper lesen: für eine fremde Seite liest die Suite nichts ein.
  datei_hochladen: async ({ req, akteur, werte, u }) => {
    const datei = await dateiAusKoerper(req, () => seiteLesen(u.db, akteur, werte.id, { jetzt: u.jetzt }));
    return json(apiDatei(await dateiSpeichern(u.db, akteur, werte.id, datei)), 201);
  },

  datei_ersetzen: async ({ req, akteur, werte, u }) => {
    const datei = await dateiAusKoerper(req, () => dateiLesen(u.db, akteur, werte.id));
    return json(apiDatei(await dateiErsetzen(u.db, akteur, werte.id, datei)));
  },
};

function entschluessele(teil: string): string {
  try {
    return decodeURIComponent(teil);
  } catch {
    return teil;
  }
}

/**
 * Beantwortet eine Anfrage an `/api/v1/<teile…>`. Host prüft die Route vorher (`hostAbweisung`).
 */
export async function apiAnfrage(req: Request, teile: readonly string[], u: ApiUmgebung): Promise<Response> {
  if (u.schranken.fehlversuche.istGesperrt(u.absender)) {
    return apiFehler(429, "zu_viele", "Zu viele Anfragen mit falschem Schlüssel. Bitte später noch einmal.", {}, { "Retry-After": "60" });
  }
  const akteur = schluesselPruefen(u.db, bearerAus(req.headers.get("authorization")), u.jetzt ?? Date.now());
  if (!akteur) {
    u.schranken.fehlversuche.check(u.absender);
    return apiFehler(401, "schluessel_ungueltig", "Ohne gültigen Schlüssel geht es nicht (Authorization: Bearer wk_…).", {}, { "WWW-Authenticate": "Bearer" });
  }
  if (!u.schranken.anfragen.check(akteur.id)) {
    return apiFehler(429, "zu_viele", "Zu viele Anfragen mit diesem Schlüssel. Bitte später noch einmal.", {}, { "Retry-After": "60" });
  }
  const treffer = finde(req.method, teile.map(entschluessele));
  if (!treffer) return apiFehler(404, "nicht_gefunden", "Diesen Endpunkt gibt es nicht.");
  if ("verben" in treffer) return apiFehler(405, "methode", "Diese Methode geht hier nicht.", {}, { Allow: treffer.verben.join(", ") });
  try {
    return await BEARBEITER[treffer.endpunkt.name]({ req, url: new URL(req.url), akteur, werte: treffer.werte, u });
  } catch (e) {
    if (e instanceof Abbruch) return e.antwort;
    if (e instanceof RevisionsKonflikt) {
      return apiFehler(409, "konflikt", e.message, { revision: e.aktuelleRevision }, { ETag: `"${e.aktuelleRevision}"` });
    }
    if (e instanceof WikiFehler) {
      if (e.code === "verboten") u.abgelehnt?.(akteur);
      const felder = felderAlsApi(e.felder);
      return apiFehler(httpStatus(e.code), e.code, e.message, felder ? { felder } : {});
    }
    throw e;
  }
}
