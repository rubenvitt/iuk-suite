import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";

/* IDA-514: die Notbremse gegen eine echte Datenbank. Erfundene Geräte und abgelehnte Meldungen verbrauchen nichts. */

const h = vi.hoisted(() => ({ db: null as unknown, foto: null as null | { grund: "fund"; status: 422; fehler: string } }));
vi.mock("@/core/auth", () => ({ auth: async () => null }));
vi.mock("@/core/turnstile/server", () => ({ pruefeTurnstile: async () => true }));
vi.mock("@/core/av/upload", () => ({ pruefeFoto: async () => h.foto }));
vi.mock("../../../../../_db/client", () => ({ getDb: () => h.db }));
vi.mock("../../../../../_lib/host", () => ({ hostAbweisung: () => null }));

import { geraetAktiv, geraetAnlegen } from "../../../../../_lib/schreiben";
import { START } from "../../../../../_lib/startbestand";
import { testDb, type TestDb } from "../../../../../_lib/testDb";

const K = { jetzt: Date.UTC(2026, 11, 30, 10), heute: "2026-12-30", wer: "Leitung" };
let db: TestDb;
let POST: typeof import("./route").POST;

const geraet = (name: string) => geraetAnlegen(db, {
  vorlage: null, gruppeId: START.gruppe.technik, artId: START.art.stromerzeuger, name, hersteller: "", typ: "", hinweise: "", pruefanleitung: "",
  seriennr: "", hiorgId: "", ortArt: "lager", ort: "Lager", fahrzeugId: null, fach: "", stunden: null,
}, K);

async function melde(id: string, foto?: Blob): Promise<number> {
  const fd = new FormData();
  fd.set("sendung", randomUUID());
  fd.set("text", "Kabel angescheuert");
  fd.set("einsatzbereit", "ja");
  if (foto) fd.set("foto", foto, "bild.jpg");
  const r = await POST(new Request(`https://wartung.example.org/g/${id}/mangel/senden`, { method: "POST", body: fd }), { params: Promise.resolve({ id }) });
  return r.status;
}

beforeEach(async () => {
  h.foto = null;
  db = testDb();
  h.db = db;
  vi.resetModules();
  ({ POST } = await import("./route"));
});

it("viele Meldungen an erfundene Geräte lassen ein echtes Gerät offen", async () => {
  const echt = geraet("Stromerzeuger 1");
  for (let i = 0; i < 70; i++) expect(await melde(randomUUID())).toBe(404);
  expect(await melde(echt)).toBe(200);
});

it("ein ausgemustertes Gerät ist 404", async () => {
  const alt = geraet("Stromerzeuger 1");
  geraetAktiv(db, alt, false, K);
  expect(await melde(alt)).toBe(404);
});

it("abgelehnte Fotos verbrauchen das Meldebudget nicht, sind aber selbst begrenzt", async () => {
  const id = geraet("Stromerzeuger 1");
  h.foto = { grund: "fund", status: 422, fehler: "Satz" };
  for (let i = 0; i < 20; i++) expect(await melde(id, new Blob(["x"]))).toBe(422);
  expect(await melde(id, new Blob(["x"]))).toBe(429);
  for (let i = 0; i < 5; i++) expect(await melde(id)).toBe(200);
  expect(await melde(id)).toBe(429);
});
