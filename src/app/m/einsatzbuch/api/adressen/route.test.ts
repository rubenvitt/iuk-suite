import { rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migriereModule } from "@/core/test-datenbank";

const DIR = "./.data/einsatzbuch-api-adressen-test";
const HOST = "einsatzbuch.localtest.me";

beforeEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  rmSync(DIR, { recursive: true, force: true });
  process.env.DATA_DIR = DIR;
  delete process.env.SUITE_HOST_EINSATZBUCH;
  delete (globalThis as { __suiteDb?: unknown }).__suiteDb;
  migriereModule("einsatzbuch");
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function req(plz: string, bearer?: string) {
  const headers: Record<string, string> = { host: HOST };
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  return new Request(`http://x/api/adressen?plz=${plz}`, { method: "GET", headers });
}

async function einRechner() {
  const { getDb } = await import("../../_db/client");
  const { ENTWICKLUNGS_KEK } = await import("../../_lib/schluessel/kek");
  const { richteRechnerEin } = await import("../../_lib/anbindung/testHilfe");
  const antwort = await richteRechnerEin(getDb(), { jetzt: new Date(), env: { EINSATZBUCH_SCHLUESSEL_KEK: ENTWICKLUNGS_KEK } });
  return antwort.geraeteToken;
}

describe("GET /api/adressen", () => {
  it("ohne Geräte-Token → 401, ohne Anfrage nach außen", async () => {
    const abruf = vi.fn();
    vi.stubGlobal("fetch", abruf);
    const { GET } = await import("./route");
    expect((await GET(req("29525"))).status).toBe(401);
    expect(abruf).not.toHaveBeenCalled();
  });

  it("keine fünf Ziffern → 400", async () => {
    const token = await einRechner();
    const { GET } = await import("./route");
    expect((await GET(req("2952", token))).status).toBe(400);
    expect((await GET(req("29525x", token))).status).toBe(400);
  });

  it("liefert Orte und Straßen und hält sie vor", async () => {
    const token = await einRechner();
    const abruf = vi.fn(async (url: string) =>
      url.includes("/Localities")
        ? Response.json([{ name: "Uelzen" }])
        : Response.json([{ name: "Bahnhofstr.", locality: "Uelzen" }], { headers: { "x-total-pages": "1" } }),
    );
    vi.stubGlobal("fetch", abruf);
    const { GET } = await import("./route");
    const a = await GET(req("29525", token));
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual({ plz: "29525", orte: ["Uelzen"], strassen: [{ name: "Bahnhofstraße", ort: "Uelzen" }] });
    expect(abruf.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining([expect.stringMatching(/^https:\/\/openplzapi\.org\/de\/Streets\?postalCode=29525&/)]));
    await GET(req("29525", token));
    expect(abruf).toHaveBeenCalledTimes(2);
  });

  it("antwortet die Quelle nicht und gibt es keinen alten Stand → 503", async () => {
    const token = await einRechner();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const { GET } = await import("./route");
    expect((await GET(req("29525", token))).status).toBe(503);
  });
});
