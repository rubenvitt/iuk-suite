import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

const t = vi.hoisted(() => ({ db: null as unknown as import("../_lib/testDb").TestDb, abgelehnt: [] as unknown[] }));
// Der Virenscan (IDA-494): sauber, solange ein Test nichts anderes sagt. Das Protokoll prüft `core/av/upload.test.ts`.
const av = vi.hoisted(() => ({ pruefeUpload: vi.fn<(b: unknown, modul: string) => Promise<{ grund: "fund" | "scanner"; status: 422 | 503; fehler: string } | null>>(async () => null) }));
vi.mock("@/core/av/upload", () => av);
vi.mock("../_db/client", () => ({ getDb: () => t.db }));
vi.mock("@/core/audit/server", async (original) => ({
  ...(await original<typeof import("@/core/audit/server")>()),
  auditDenied: (...args: unknown[]) => { t.abgelehnt.push(args); },
}));

import { bauServer } from "@/app/m/mcp/_lib/server";
import type { McpPerson } from "@/app/m/mcp/_lib/token";
import { gruppenMitglieder } from "../_db/schema";
import { ADMIN, GRUPPE } from "../_lib/testAkteure";
import { testDb } from "../_lib/testDb";
import { bereichAnlegen, seiteAendern, seiteAnlegen, seiteLesen } from "../_lib/vorgaenge";
import { WIKI_WERKZEUGE, wikiMcp } from "./werkzeuge";

let ordner: string;
let altesDataDir: string | undefined;
beforeAll(() => { altesDataDir = process.env.DATA_DIR; ordner = mkdtempSync(join(tmpdir(), "wiki-mcp-")); process.env.DATA_DIR = ordner; });
afterAll(() => { if (altesDataDir === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = altesDataDir; rmSync(ordner, { recursive: true, force: true }); });

const person = (groups: string[]): McpPerson => ({ sub: "sub-mcp", name: "Helferin B", email: "helferin@example.org", groups });
/** Mit Modulzugang und Mitglied der Wiki-Gruppe „Test I&K“ — die Mitgliedschaft steht nur in der Datenbank (WIKI-3). */
function iuk(): McpPerson {
  t.db.insert(gruppenMitglieder).values({ gruppeId: GRUPPE.iuk, nutzer: "sub-mcp", name: "Helferin B", angelegtAm: 1 }).onConflictDoNothing().run();
  return person(["wiki-nutzer"]);
}

async function verbinde(p: McpPerson) {
  const server = bauServer(p, [wikiMcp]);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  const namen = (await client.listTools()).tools.map((w) => w.name);
  const rufe = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { namen, rufe };
}
const json = <T = unknown>(r: CallToolResult) => JSON.parse((r.content[0] as { text: string }).text) as T;
const text = (r: CallToolResult) => (r.content[0] as { text: string }).text;

let funk: { id: string; slug: string };
let drohnen: { id: string; slug: string };
let kanaele: { id: string };

beforeEach(() => {
  t.db = testDb();
  t.abgelehnt = [];
  funk = bereichAnlegen(t.db, ADMIN, { name: "Funk", lesenAlle: true, schreiben: [GRUPPE.iuk] });
  drohnen = bereichAnlegen(t.db, ADMIN, { name: "Drohnen", lesen: [GRUPPE.uav], schreiben: [GRUPPE.uav] });
  kanaele = seiteAnlegen(t.db, ADMIN, { bereichId: funk.id, titel: "Kanäle", inhalt: "TMO 1 für die Führung" });
  seiteAnlegen(t.db, ADMIN, { bereichId: drohnen.id, titel: "Aufstieg", inhalt: "TMO 1 nur UAV" });
});

describe("Wiki im MCP-Server", () => {
  it("ohne Zugang keine Werkzeuge; mit Zugang alle aus WIKI_WERKZEUGE", async () => {
    expect((await verbinde(person(["wartung-nutzer"]))).namen).toEqual([]);
    const { namen } = await verbinde(person(["wiki-nutzer"]));
    expect(namen.sort()).toEqual(WIKI_WERKZEUGE.map((w) => w.name).sort());
    expect(namen).toEqual(expect.arrayContaining([
      "wiki_bereiche", "wiki_seiten", "wiki_seite", "wiki_suchen", "wiki_seite_anlegen", "wiki_seite_aendern", "wiki_seite_verschieben",
    ]));
  });

  it("lesen nur, was die Person lesen darf; ein fremder Bereich ist „gibt es nicht“", async () => {
    const { rufe } = await verbinde(person(["wiki-nutzer"]));
    expect(json<{ id: string }[]>(await rufe("wiki_bereiche")).map((b) => b.id)).toEqual([funk.id]);
    const baum = json<{ seiten: { id: string }[] }>(await rufe("wiki_seiten", { bereich: funk.slug }));
    expect(baum.seiten.map((s) => s.id)).toEqual([kanaele.id]);
    const fremd = await rufe("wiki_seiten", { bereich: drohnen.id });
    expect(fremd.isError).toBe(true);
    expect(text(fremd)).toMatch(/gibt es nicht/);
    expect(json<{ seite_id: string }[]>(await rufe("wiki_suchen", { begriff: "TMO" })).map((t) => t.seite_id)).toEqual([kanaele.id]);
    const seite = json<{ revision: number; markdown: string; dateien: unknown[] }>(await rufe("wiki_seite", { seite_id: kanaele.id }));
    expect(seite).toMatchObject({ revision: 1, markdown: "TMO 1 für die Führung", dateien: [] });
  });

  it("schreiben ohne Schreibrecht: abgelehnt mit Audit-Zeile", async () => {
    const { rufe } = await verbinde(person(["wiki-nutzer"]));
    const r = await rufe("wiki_seite_anlegen", { bereich: funk.id, titel: "Neu" });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/nur lesen/);
    expect(t.abgelehnt).toHaveLength(1);
  });

  it("anlegen, ändern mit Revision, Konflikt nennt die aktuelle Revision", async () => {
    const { rufe } = await verbinde(iuk());
    const neu = json<{ id: string; revision: number; eltern_id: string }>(await rufe("wiki_seite_anlegen", { bereich: funk.slug, titel: "Akkus", markdown: "Laden", eltern_id: kanaele.id }));
    expect(neu).toMatchObject({ revision: 1, eltern_id: kanaele.id });
    const geaendert = json<{ revision: number; markdown: string }>(await rufe("wiki_seite_aendern", { seite_id: neu.id, revision: 1, markdown: "Laden nach jedem Dienst" }));
    expect(geaendert).toMatchObject({ revision: 2, markdown: "Laden nach jedem Dienst" });
    seiteAendern(t.db, ADMIN, neu.id, { revision: 2, inhalt: "von jemand anderem" });
    const konflikt = await rufe("wiki_seite_aendern", { seite_id: neu.id, revision: 2, markdown: "meins" });
    expect(konflikt.isError).toBe(true);
    expect(text(konflikt)).toMatch(/Aktuelle revision: 3\./);
    expect(seiteLesen(t.db, ADMIN, neu.id).seite.inhalt).toBe("von jemand anderem");
  });

  it("verschieben: auf die oberste Ebene und unter eine andere Seite; Zyklen abgelehnt", async () => {
    const { rufe } = await verbinde(iuk());
    const akkus = json<{ id: string }>(await rufe("wiki_seite_anlegen", { bereich: funk.id, titel: "Akkus", eltern_id: kanaele.id }));
    expect(json<{ eltern_id: string | null }>(await rufe("wiki_seite_verschieben", { seite_id: akkus.id, eltern_id: null })).eltern_id).toBeNull();
    expect(json<{ eltern_id: string | null }>(await rufe("wiki_seite_verschieben", { seite_id: kanaele.id, eltern_id: akkus.id })).eltern_id).toBe(akkus.id);
    const zyklus = await rufe("wiki_seite_verschieben", { seite_id: akkus.id, eltern_id: kanaele.id });
    expect(zyklus.isError).toBe(true);
  });

  it("Datei als Base64 anhängen; kaputtes Base64 und falscher Typ sind Fehler", async () => {
    const { rufe } = await verbinde(iuk());
    const png = await sharp({ create: { width: 4, height: 3, channels: 3, background: "#c00" } }).png().toBuffer();
    const d = json<{ id: string; markdown: string }>(await rufe("wiki_datei_hochladen", { seite_id: kanaele.id, name: "karte.png", inhalt_base64: png.toString("base64") }));
    expect(d.markdown).toBe(`![karte.png](/dateien/${d.id})`);
    const neu = json<{ id: string; name: string }>(await rufe("wiki_datei_ersetzen", { datei_id: d.id, name: "karte-2.png", inhalt_base64: png.toString("base64") }));
    expect(neu).toMatchObject({ id: d.id, name: "karte-2.png" });
    expect((await rufe("wiki_datei_hochladen", { seite_id: kanaele.id, name: "x", inhalt_base64: "%%%" })).isError).toBe(true);
    const svg = await rufe("wiki_datei_hochladen", { seite_id: kanaele.id, name: "x.svg", inhalt_base64: Buffer.from("<svg/>").toString("base64") });
    expect(svg.isError).toBe(true);
    expect(text(svg)).toMatch(/Nur Bilder/);
  });

  it("gibt keine Daten von Personen heraus", async () => {
    const { rufe } = await verbinde(iuk());
    await rufe("wiki_seite_aendern", { seite_id: kanaele.id, revision: 1, titel: "Kanäle neu" });
    const alles = [
      await rufe("wiki_bereiche"), await rufe("wiki_seiten", { bereich: funk.id }), await rufe("wiki_seite", { seite_id: kanaele.id }),
      await rufe("wiki_suchen", { begriff: "TMO" }),
    ].map((r) => JSON.stringify(r)).join("\n");
    expect(alles).not.toMatch(/Helferin B|helferin@example\.org|sub-mcp|Admin|wiki-nutzer|Test I&K|Test UAV/);
    expect(alles).not.toContain(GRUPPE.iuk);
  });
});
