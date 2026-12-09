import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AbstimmenDb } from "../../../_db/client";
import { testDb } from "../../../_lib/testDb";
import { ergebnisZeichen } from "../../../_lib/wahl/abfragen";
import { loescheWahl } from "../../../_lib/wahl/loeschen";
import { offeneTestWahl, zaehleTestWahl } from "../../../_lib/wahl/testWahl";

const h = vi.hoisted(() => ({ db: null as unknown as AbstimmenDb }));
vi.mock("../../../_db/client", () => ({ getDb: () => h.db }));

import { GET } from "./route";

const vorher = process.env.AUTH_SECRET;
beforeAll(() => { process.env.AUTH_SECRET = "test-geheimnis-fuer-abstimmen"; });
afterAll(() => { if (vorher === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = vorher; });
beforeEach(() => { h.db = testDb(); });

const hole = (geheimnis: string) =>
  GET(new Request(`http://abstimmen.localtest.me/beamer/${geheimnis}/stand`), { params: Promise.resolve({ geheimnis }) });

describe("GET /beamer/<geheimnis>/stand", () => {
  it("vor der Auszählung nur Zustand und Beteiligung — ohne `ergebnis`-Schlüssel", async () => {
    const w = await offeneTestWahl(h.db, "sub-a", 4);
    const r = await hole(w.beamerGeheimnis);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("no-store");
    const body = await r.json();
    expect(body).toEqual({ status: "offen", abgegeben: 0, ausgegeben: 4 });
    expect(Object.keys(body)).not.toContain("ergebnis");
  });

  it("geschlossen: auch ohne Ergebnis", async () => {
    const w = await offeneTestWahl(h.db);
    (h.db as unknown as { $client: { prepare(s: string): { run(...p: unknown[]): unknown } } }).$client
      .prepare("UPDATE wahlen SET status = 'geschlossen' WHERE id = ?").run(w.id);
    const body = await (await hole(w.beamerGeheimnis)).json();
    expect(body.status).toBe("geschlossen");
    expect("ergebnis" in body).toBe(false);
  });

  it("nach der Auszählung mit Ergebnis", async () => {
    const w = await offeneTestWahl(h.db, "sub-a", 5);
    zaehleTestWahl(h.db, w);
    const body = await (await hole(w.beamerGeheimnis)).json();
    expect(body).toMatchObject({ status: "ausgezaehlt", abgegeben: 3, ausgegeben: 5 });
    expect(body.ergebnis).toMatchObject({ abgegeben: 3, ungueltig: 0, gleichstand: false });
    expect(body.ergebnis.zeilen[0]).toMatchObject({ kandidatId: w.kandidaten[0].id, stimmen: 2, gewaehlt: true });
  });

  it("falsches oder kaputtes Geheimnis → 404", async () => {
    await offeneTestWahl(h.db);
    expect((await hole("x".repeat(24))).status).toBe(404);
    expect((await hole("kurz")).status).toBe(404);
    expect((await hole("")).status).toBe(404);
  });

  it("das Zeichen des Ergebnislinks öffnet den Beamer nicht", async () => {
    const w = await offeneTestWahl(h.db);
    zaehleTestWahl(h.db, w);
    expect((await hole(await ergebnisZeichen(w.id))).status).toBe(404);
    expect((await hole(w.id)).status).toBe(404);
  });

  it("gelöschte Wahl → 404", async () => {
    const w = await offeneTestWahl(h.db);
    zaehleTestWahl(h.db, w);
    expect((await hole(w.beamerGeheimnis)).status).toBe(200);
    expect(loescheWahl(h.db, w.id)).toBe(true);
    expect((await hole(w.beamerGeheimnis)).status).toBe(404);
  });
});
