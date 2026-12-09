import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AbstimmenDb } from "../../../../_db/client";
import { testDb } from "../../../../_lib/testDb";
import { loescheWahl } from "../../../../_lib/wahl/loeschen";
import { offeneTestWahl, zaehleTestWahl } from "../../../../_lib/wahl/testWahl";

const h = vi.hoisted(() => ({ db: null as unknown as AbstimmenDb, auth: vi.fn() }));
vi.mock("@/core/auth", () => ({ auth: h.auth }));
vi.mock("../../../../_db/client", () => ({ getDb: () => h.db }));

import { GET } from "./route";

const LEITUNG = { user: { id: "sub-leitung", name: "Wahl Leitung", email: "l@example.org", groups: ["abstimmen-nutzer"] } };
const FREMD = { user: { id: "sub-fremd", name: "Fremde Person", email: "f@example.org", groups: ["abstimmen-nutzer"] } };
const ADMIN = { user: { id: "sub-admin", name: "Admin", email: "a@example.org", groups: ["abstimmen-admin"] } };

const vorher = process.env.AUTH_SECRET;
beforeAll(() => { process.env.AUTH_SECRET = "test-geheimnis-fuer-abstimmen"; });
afterAll(() => { if (vorher === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = vorher; });
beforeEach(() => {
  h.db = testDb();
  h.auth.mockResolvedValue(LEITUNG);
});

const hole = (wahlId: string, opt: { host?: string; format?: string } = {}) =>
  GET(
    new Request(`http://intern/m/abstimmen/wahlen/${wahlId}/ergebnis.png${opt.format ? `?format=${opt.format}` : ""}`, {
      headers: { host: opt.host ?? "abstimmen.localtest.me" },
    }),
    { params: Promise.resolve({ wahlId }) },
  );

async function breite(r: Response): Promise<number> {
  return new DataView(await r.arrayBuffer()).getUint32(16);
}

describe("GET …/wahlen/<id>/ergebnis.png", () => {
  it("vor der Auszählung 404 — auch für die Wahlleitung", async () => {
    const w = await offeneTestWahl(h.db);
    expect((await hole(w.id)).status).toBe(404);
  });

  it("nach der Auszählung 200 image/png, Hochformat als Vorgabe, Querformat auf Wunsch", async () => {
    const w = await offeneTestWahl(h.db);
    zaehleTestWahl(h.db, w);
    const r = await hole(w.id);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("content-disposition")).toContain("ergebnis-jugendsprecher-in-hoch.png");
    expect(await breite(r)).toBe(1080);
    expect(await breite(await hole(w.id, { format: "quer" }))).toBe(1200);
    expect(await breite(await hole(w.id, { format: "unsinn" }))).toBe(1080);
  }, 60_000);

  it("fremde Person → 404; Modul-Admin darf", async () => {
    const w = await offeneTestWahl(h.db);
    zaehleTestWahl(h.db, w);
    h.auth.mockResolvedValue(FREMD);
    expect((await hole(w.id)).status).toBe(404);
    h.auth.mockResolvedValue(ADMIN);
    expect((await hole(w.id)).status).toBe(200);
  }, 30_000);

  it("ohne Sitzung, ohne Gruppe, fremder Host oder unbekannte Wahl → 404", async () => {
    const w = await offeneTestWahl(h.db);
    zaehleTestWahl(h.db, w);
    h.auth.mockResolvedValue(null);
    expect((await hole(w.id)).status).toBe(404);
    h.auth.mockResolvedValue({ user: { ...LEITUNG.user, groups: [] } });
    expect((await hole(w.id)).status).toBe(404);
    h.auth.mockResolvedValue(LEITUNG);
    expect((await hole(w.id, { host: "portal.localtest.me" })).status).toBe(404);
    expect((await hole("gibt-es-nicht")).status).toBe(404);
  });

  it("gelöschte Wahl → 404", async () => {
    const w = await offeneTestWahl(h.db);
    zaehleTestWahl(h.db, w);
    expect(loescheWahl(h.db, w.id)).toBe(true);
    expect((await hole(w.id)).status).toBe(404);
  });
});
