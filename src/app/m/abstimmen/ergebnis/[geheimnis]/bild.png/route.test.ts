import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AbstimmenDb } from "../../../_db/client";
import { testDb } from "../../../_lib/testDb";
import { ergebnisZeichen } from "../../../_lib/wahl/abfragen";
import { loescheWahl } from "../../../_lib/wahl/loeschen";
import { offeneTestWahl, setzeErgebnisOeffentlich, zaehleTestWahl } from "../../../_lib/wahl/testWahl";

const h = vi.hoisted(() => ({ db: null as unknown as AbstimmenDb }));
vi.mock("../../../_db/client", () => ({ getDb: () => h.db }));

import { GET } from "./route";

const vorher = process.env.AUTH_SECRET;
beforeAll(() => { process.env.AUTH_SECRET = "test-geheimnis-fuer-abstimmen"; });
afterAll(() => { if (vorher === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = vorher; });
beforeEach(() => { h.db = testDb(); });

const hole = (geheimnis: string, format?: string) =>
  GET(new Request(`http://abstimmen.localtest.me/ergebnis/${geheimnis}/bild.png${format ? `?format=${format}` : ""}`), {
    params: Promise.resolve({ geheimnis }),
  });

describe("GET /ergebnis/<geheimnis>/bild.png (öffentlich)", () => {
  it("nur wenn ausgezählt UND der Schalter an ist", async () => {
    const w = await offeneTestWahl(h.db);
    const zeichen = await ergebnisZeichen(w.id);
    setzeErgebnisOeffentlich(h.db, w.id, true);
    expect((await hole(zeichen)).status).toBe(404);

    zaehleTestWahl(h.db, w);
    setzeErgebnisOeffentlich(h.db, w.id, false);
    expect((await hole(zeichen)).status).toBe(404);

    setzeErgebnisOeffentlich(h.db, w.id, true);
    const r = await hole(zeichen, "quer");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("cache-control")).toBe("no-store");

    // Schalter wieder aus → sofort 404.
    setzeErgebnisOeffentlich(h.db, w.id, false);
    expect((await hole(zeichen)).status).toBe(404);
    expect(new DataView(await r.arrayBuffer()).getUint32(16)).toBe(1200);
  }, 30_000);

  it("das Beamer-Geheimnis öffnet den Ergebnislink nicht; ein verfälschter MAC auch nicht", async () => {
    const w = await offeneTestWahl(h.db);
    zaehleTestWahl(h.db, w);
    setzeErgebnisOeffentlich(h.db, w.id, true);
    expect((await hole(w.beamerGeheimnis)).status).toBe(404);
    const zeichen = await ergebnisZeichen(w.id);
    const falsch = zeichen.slice(0, -1) + (zeichen.endsWith("A") ? "B" : "A");
    expect((await hole(falsch)).status).toBe(404);
    expect((await hole(`${w.id}-`)).status).toBe(404);
    expect((await hole("y".repeat(24))).status).toBe(404);
  });

  it("gelöschte Wahl → 404, auch mit Schalter an", async () => {
    const w = await offeneTestWahl(h.db);
    zaehleTestWahl(h.db, w);
    setzeErgebnisOeffentlich(h.db, w.id, true);
    const zeichen = await ergebnisZeichen(w.id);
    expect(loescheWahl(h.db, w.id)).toBe(true);
    expect((await hole(zeichen)).status).toBe(404);
  });
});
