import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN, IUK, GRUPPE } from "../testAkteure";
import { testDb, type TestDb } from "../testDb";
import type { Akteur } from "../typen";
import { bereichAnlegen, schluesselAnlegen, schluesselWiderrufen, seiteAendern, seiteAnlegen } from "../vorgaenge";
import { API_SCHRANKE, apiAnfrage, neueApiSchranken, revisionAusIfMatch, type ApiUmgebung } from "./anfrage";
import { ENDPUNKTE, finde } from "./endpunkte";
// Der Virenscan (IDA-494): sauber, solange ein Test nichts anderes sagt. Das Protokoll prüft `core/av/upload.test.ts`.
const av = vi.hoisted(() => ({ pruefeUpload: vi.fn<(b: unknown, modul: string) => Promise<{ grund: "fund" | "scanner"; status: 422 | 503; fehler: string } | null>>(async () => null) }));
vi.mock("@/core/av/upload", () => av);

let ordner: string;
let altesDataDir: string | undefined;
beforeAll(() => { altesDataDir = process.env.DATA_DIR; ordner = mkdtempSync(join(tmpdir(), "wiki-api-")); process.env.DATA_DIR = ordner; });
afterAll(() => { if (altesDataDir === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = altesDataDir; rmSync(ordner, { recursive: true, force: true }); });

let db: TestDb;
let u: ApiUmgebung;
let abgelehnt: ReturnType<typeof vi.fn<(a: Akteur) => void>>;
let funk: { id: string; slug: string };
let drohnen: { id: string; slug: string };
let seite: { id: string };
let geheim: { id: string };
let leser: string;
let schreiber: string;

beforeEach(() => {
  db = testDb();
  abgelehnt = vi.fn<(a: Akteur) => void>();
  u = { db, schranken: neueApiSchranken(), absender: "203.0.113.7", abgelehnt };
  funk = bereichAnlegen(db, ADMIN, { name: "Funk und Kommunikation", lesenAlle: true, schreiben: [GRUPPE.iuk] });
  drohnen = bereichAnlegen(db, ADMIN, { name: "Drohnen", lesen: [GRUPPE.uav], schreiben: [GRUPPE.uav] });
  seite = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle", inhalt: "# Rufgruppen\n\nTMO 1 für die Führung." });
  geheim = seiteAnlegen(db, ADMIN, { bereichId: drohnen.id, titel: "Aufstieg", inhalt: "Nur für UAV." });
  leser = schluesselAnlegen(db, ADMIN, { name: "Lagemonitor", recht: "lesen", bereichIds: [funk.id] }).klartext;
  schreiber = schluesselAnlegen(db, ADMIN, { name: "Importer", recht: "schreiben", bereichIds: [funk.id] }).klartext;
});

const URL_BASIS = "http://wiki.localtest.me/api/v1";
function anfrage(methode: string, pfad: string, optionen: { schluessel?: string | null; body?: BodyInit; kopf?: Record<string, string> } = {}) {
  const kopf: Record<string, string> = { ...optionen.kopf };
  if (optionen.schluessel) kopf.authorization = `Bearer ${optionen.schluessel}`;
  const req = new Request(`${URL_BASIS}${pfad}`, { method: methode, headers: kopf, body: optionen.body });
  return apiAnfrage(req, pfad.split("?")[0].split("/").filter(Boolean), u);
}
const jsonKopf = { "content-type": "application/json" };
const fehlerCode = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;

describe("Schlüssel", () => {
  it("ohne, falsch geformt, unbekannt oder widerrufen: 401 mit WWW-Authenticate", async () => {
    const r = await anfrage("GET", "/bereiche");
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toBe("Bearer");
    expect(await fehlerCode(r)).toBe("schluessel_ungueltig");
    expect((await anfrage("GET", "/bereiche", { schluessel: "wk_kurz" })).status).toBe(401);
    expect((await anfrage("GET", "/bereiche", { schluessel: `wk_${"a".repeat(43)}` })).status).toBe(401);
    const weg = schluesselAnlegen(db, ADMIN, { name: "Alt", recht: "lesen", bereichIds: [funk.id] });
    expect((await anfrage("GET", "/bereiche", { schluessel: weg.klartext })).status).toBe(200);
    schluesselWiderrufen(db, ADMIN, weg.schluessel.id);
    expect((await anfrage("GET", "/bereiche", { schluessel: weg.klartext })).status).toBe(401);
  });

  it("zu viele falsche Schlüssel von einer Adresse: 429 mit Retry-After, auch für einen richtigen", async () => {
    for (let i = 0; i < API_SCHRANKE.fehlMax; i++) expect((await anfrage("GET", "/bereiche")).status).toBe(401);
    const r = await anfrage("GET", "/bereiche", { schluessel: leser });
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("60");
    u = { ...u, absender: "198.51.100.1" };
    expect((await anfrage("GET", "/bereiche", { schluessel: leser })).status).toBe(200);
  });

  it("Antworten tragen no-store", async () => {
    expect((await anfrage("GET", "/bereiche", { schluessel: leser })).headers.get("cache-control")).toBe("no-store");
  });
});

describe("Umfang eines Schlüssels", () => {
  it("bereiche: nur die des Schlüssels, schreibbar nach Recht", async () => {
    const lesen = await (await anfrage("GET", "/bereiche", { schluessel: leser })).json();
    expect(lesen).toEqual({ bereiche: [{ id: funk.id, name: "Funk und Kommunikation", slug: funk.slug, schreibbar: false }] });
    const schreiben = await (await anfrage("GET", "/bereiche", { schluessel: schreiber })).json();
    expect(schreiben.bereiche[0].schreibbar).toBe(true);
  });

  it("Seitenbaum über Kennung oder Slug; ein fremder Bereich ist 404, nicht 403", async () => {
    const r = await anfrage("GET", `/bereiche/${funk.slug}/seiten`, { schluessel: leser });
    expect(r.status).toBe(200);
    expect((await r.json()).seiten).toEqual([expect.objectContaining({ id: seite.id, titel: "Kanäle", kinder: [] })]);
    expect((await anfrage("GET", `/bereiche/${funk.id}/seiten`, { schluessel: leser })).status).toBe(200);
    const fremd = await anfrage("GET", `/bereiche/${drohnen.id}/seiten`, { schluessel: leser });
    expect(fremd.status).toBe(404);
    expect(await fehlerCode(fremd)).toBe("nicht_gefunden");
    expect((await anfrage("GET", `/bereiche/gibt-es-nicht/seiten`, { schluessel: leser })).status).toBe(404);
  });

  it("eine Seite eines fremden Bereichs ist 404 — lesend wie schreibend", async () => {
    expect((await anfrage("GET", `/seiten/${geheim.id}`, { schluessel: schreiber })).status).toBe(404);
    const put = await anfrage("PUT", `/seiten/${geheim.id}`, { schluessel: schreiber, body: JSON.stringify({ markdown: "x" }), kopf: { ...jsonKopf, "if-match": '"1"' } });
    expect(put.status).toBe(404);
    expect((await anfrage("DELETE", `/seiten/${geheim.id}`, { schluessel: schreiber })).status).toBe(404);
    expect(abgelehnt).not.toHaveBeenCalled();
  });

  it("lesen ja, schreiben nein: 403 und eine Audit-Zeile", async () => {
    const r = await anfrage("POST", `/bereiche/${funk.id}/seiten`, { schluessel: leser, body: JSON.stringify({ titel: "Neu" }), kopf: jsonKopf });
    expect(r.status).toBe(403);
    expect(await fehlerCode(r)).toBe("verboten");
    expect(abgelehnt).toHaveBeenCalledWith(expect.objectContaining({ art: "schluessel", name: "Lagemonitor" }));
    expect((await anfrage("DELETE", `/seiten/${seite.id}`, { schluessel: leser })).status).toBe(403);
  });

  it("Suche nur im Umfang; ohne Begriff 422", async () => {
    seiteAnlegen(db, ADMIN, { bereichId: drohnen.id, titel: "Führung UAV", inhalt: "TMO 1" });
    const r = await (await anfrage("GET", "/suche?q=TMO", { schluessel: leser })).json();
    expect(r.treffer.map((t: { seite_id: string }) => t.seite_id)).toEqual([seite.id]);
    expect((await anfrage("GET", `/suche?q=TMO&bereich=${drohnen.id}`, { schluessel: leser })).status).toBe(404);
    const leer = await anfrage("GET", "/suche?q=", { schluessel: leser });
    expect(leer.status).toBe(422);
    expect((await leer.json()).error.felder).toEqual({ q: expect.any(String) });
  });
});

describe("Seiten lesen", () => {
  it("Markdown mit ETag, ?format=html gerendert, Pfad und Dateien — ohne Personenbezug", async () => {
    const r = await anfrage("GET", `/seiten/${seite.id}`, { schluessel: leser });
    expect(r.status).toBe(200);
    expect(r.headers.get("etag")).toBe('"1"');
    const s = await r.json();
    expect(s).toMatchObject({ id: seite.id, revision: 1, markdown: expect.stringContaining("TMO 1"), pfad: [], dateien: [] });
    expect(s.html).toBeUndefined();
    const html = await (await anfrage("GET", `/seiten/${seite.id}?format=html`, { schluessel: leser })).json();
    expect(html.html).toContain("<h2");
    expect((await anfrage("GET", `/seiten/${seite.id}?format=pdf`, { schluessel: leser })).status).toBe(422);
    expect(JSON.stringify(s) + JSON.stringify(html)).not.toMatch(/Funkerin|sub-iuk|Admin/);
  });

  it("unbekannter Endpunkt 404, falsche Methode 405 mit Allow", async () => {
    expect((await anfrage("GET", "/gibt/es/nicht", { schluessel: leser })).status).toBe(404);
    const r = await anfrage("PATCH", `/seiten/${seite.id}`, { schluessel: leser });
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("GET, PUT, DELETE");
    expect((await anfrage("GET", "/seiten/keine-uuid", { schluessel: leser })).status).toBe(404);
  });
});

describe("Seiten schreiben", () => {
  it("anlegen: 201, Location und ETag; Autor ist der Schlüssel, nicht eine Person", async () => {
    const r = await anfrage("POST", `/bereiche/${funk.slug}/seiten`, {
      schluessel: schreiber, body: JSON.stringify({ titel: "Akkus", markdown: "Laden", eltern_id: seite.id, notiz: "per API" }), kopf: jsonKopf,
    });
    expect(r.status).toBe(201);
    const s = await r.json();
    expect(r.headers.get("location")).toBe(`/api/v1/seiten/${s.id}`);
    expect(r.headers.get("etag")).toBe('"1"');
    expect(s).toMatchObject({ titel: "Akkus", eltern_id: seite.id, markdown: "Laden", revision: 1 });
    expect(JSON.stringify(s)).not.toContain("Importer");
  });

  it("ungültige Eingabe: 422 mit Feldern in API-Namen; kein JSON: 415; kaputtes JSON: 400", async () => {
    const r = await anfrage("POST", `/bereiche/${funk.id}/seiten`, { schluessel: schreiber, body: JSON.stringify({ titel: " ", eltern_id: "nein" }), kopf: jsonKopf });
    expect(r.status).toBe(422);
    expect(Object.keys((await r.json()).error.felder).sort()).toEqual(["eltern_id", "titel"]);
    expect((await anfrage("POST", `/bereiche/${funk.id}/seiten`, { schluessel: schreiber, body: "titel=x", kopf: { "content-type": "text/plain" } })).status).toBe(415);
    expect((await anfrage("POST", `/bereiche/${funk.id}/seiten`, { schluessel: schreiber, body: "{", kopf: jsonKopf })).status).toBe(400);
  });

  it("ändern mit If-Match: neue Revision und ETag; alte Revision: 409 mit der aktuellen", async () => {
    const r = await anfrage("PUT", `/seiten/${seite.id}`, { schluessel: schreiber, body: JSON.stringify({ markdown: "neu" }), kopf: { ...jsonKopf, "if-match": '"1"' } });
    expect(r.status).toBe(200);
    expect(r.headers.get("etag")).toBe('"2"');
    expect((await r.json()).revision).toBe(2);
    const konflikt = await anfrage("PUT", `/seiten/${seite.id}`, { schluessel: schreiber, body: JSON.stringify({ markdown: "alt" }), kopf: { ...jsonKopf, "if-match": "1" } });
    expect(konflikt.status).toBe(409);
    expect(konflikt.headers.get("etag")).toBe('"2"');
    expect((await konflikt.json()).error).toMatchObject({ code: "konflikt", revision: 2 });
  });

  it("ändern mit revision im Körper; ohne Revision 428; widersprüchlich oder unlesbar 422", async () => {
    seiteAendern(db, IUK, seite.id, { revision: 1, inhalt: "zwei" });
    const ok = await anfrage("PUT", `/seiten/${seite.id}`, { schluessel: schreiber, body: JSON.stringify({ revision: 2, titel: "Kanäle neu" }), kopf: jsonKopf });
    expect(ok.status).toBe(200);
    expect((await ok.json()).titel).toBe("Kanäle neu");
    const ohne = await anfrage("PUT", `/seiten/${seite.id}`, { schluessel: schreiber, body: JSON.stringify({ markdown: "x" }), kopf: jsonKopf });
    expect(ohne.status).toBe(428);
    expect(await fehlerCode(ohne)).toBe("revision_fehlt");
    expect((await anfrage("PUT", `/seiten/${seite.id}`, { schluessel: schreiber, body: JSON.stringify({ revision: 2, markdown: "x" }), kopf: { ...jsonKopf, "if-match": '"3"' } })).status).toBe(422);
    expect((await anfrage("PUT", `/seiten/${seite.id}`, { schluessel: schreiber, body: JSON.stringify({ markdown: "x" }), kopf: { ...jsonKopf, "if-match": "*" } })).status).toBe(422);
  });

  it("löschen: Papierkorb, danach 404", async () => {
    const r = await anfrage("DELETE", `/seiten/${seite.id}`, { schluessel: schreiber });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ papierkorb: 1 });
    expect((await anfrage("GET", `/seiten/${seite.id}`, { schluessel: schreiber })).status).toBe(404);
  });

  it("zu großer JSON-Körper: 413", async () => {
    const r = await anfrage("POST", `/bereiche/${funk.id}/seiten`, { schluessel: schreiber, body: JSON.stringify({ titel: "x", markdown: "a".repeat(1024 * 1024) }), kopf: jsonKopf });
    expect(r.status).toBe(413);
  });
});

describe("Dateien", () => {
  const form = (datei: Blob, name: string) => {
    const f = new FormData();
    f.set("datei", datei, name);
    return f;
  };

  it("multipart: Bild angehängt, 201 mit Markdown-Schnipsel; danach an der Seite gelistet", async () => {
    const png = await sharp({ create: { width: 4, height: 3, channels: 3, background: "#c00" } }).png().toBuffer();
    const r = await anfrage("POST", `/seiten/${seite.id}/dateien`, { schluessel: schreiber, body: form(new Blob([new Uint8Array(png)], { type: "image/png" }), "karte.png") });
    expect(r.status).toBe(201);
    const d = await r.json();
    expect(d).toMatchObject({ seite_id: seite.id, art: "bild", mime: "image/png", markdown: `![karte.png](/dateien/${d.id})` });
    expect((await (await anfrage("GET", `/seiten/${seite.id}`, { schluessel: leser })).json()).dateien).toEqual([expect.objectContaining({ id: d.id })]);
  });

  it("PUT ersetzt den Inhalt unter derselben Kennung; Leserecht allein 403, unbekannt 404", async () => {
    const pdf = (t: string) => new Blob([`%PDF-1.4\n${t}\n%%EOF`], { type: "application/pdf" });
    const d = await (await anfrage("POST", `/seiten/${seite.id}/dateien`, { schluessel: schreiber, body: form(pdf("1"), "ordnung.pdf") })).json();
    const r = await anfrage("PUT", `/dateien/${d.id}`, { schluessel: schreiber, body: form(pdf("zwei"), "ordnung-neu.pdf") });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ id: d.id, pfad: d.pfad, name: "ordnung-neu.pdf" });
    expect((await anfrage("PUT", `/dateien/${d.id}`, { schluessel: leser, body: form(pdf("3"), "x.pdf") })).status).toBe(403);
    expect((await anfrage("PUT", "/dateien/00000000-0000-4000-8000-000000000000", { schluessel: schreiber, body: form(pdf("3"), "x.pdf") })).status).toBe(404);
  });

  it("kein multipart 415, falscher Typ 415, Leserecht allein 403, fremde Seite 404, zu groß 413", async () => {
    expect((await anfrage("POST", `/seiten/${seite.id}/dateien`, { schluessel: schreiber, body: "x", kopf: jsonKopf })).status).toBe(415);
    const svg = new Blob(["<svg xmlns='http://www.w3.org/2000/svg'/>"], { type: "image/svg+xml" });
    expect((await anfrage("POST", `/seiten/${seite.id}/dateien`, { schluessel: schreiber, body: form(svg, "x.svg") })).status).toBe(415);
    expect((await anfrage("POST", `/seiten/${seite.id}/dateien`, { schluessel: leser, body: form(svg, "x.svg") })).status).toBe(403);
    expect((await anfrage("POST", `/seiten/${geheim.id}/dateien`, { schluessel: schreiber, body: form(svg, "x.svg") })).status).toBe(404);
    const gross = await anfrage("POST", `/seiten/${seite.id}/dateien`, { schluessel: schreiber, body: "x", kopf: { "content-type": "multipart/form-data; boundary=x", "content-length": String(20 * 1024 * 1024) } });
    expect(gross.status).toBe(413);
  });
});

describe("Endpunkte", () => {
  it("If-Match: Zahl, in Anführungszeichen, schwach; sonst unlesbar", () => {
    expect(revisionAusIfMatch('"3"')).toBe(3);
    expect(revisionAusIfMatch('W/"12"')).toBe(12);
    expect(revisionAusIfMatch("4")).toBe(4);
    expect(revisionAusIfMatch(null)).toBeUndefined();
    expect(revisionAusIfMatch("*")).toBeNull();
  });

  it("jeder Endpunkt ist eindeutig erreichbar", () => {
    for (const e of ENDPUNKTE) {
      const teile = e.pfad.split("?")[0].split("/").filter(Boolean).map((t) => (t.startsWith("{") ? "x" : t));
      expect(finde(e.verb, teile), `${e.verb} ${e.pfad}`).toMatchObject({ endpunkt: { name: e.name } });
    }
    expect(new Set(ENDPUNKTE.map((e) => `${e.verb} ${e.pfad.split("?")[0]}`)).size).toBe(ENDPUNKTE.length);
  });
});
